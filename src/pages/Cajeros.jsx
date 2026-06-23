import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { supabase } from '../lib/supabaseClient'
import { usernameAEmail } from '../lib/constants'

// Cliente Supabase TEMPORAL y aislado: para el alta rápida crea el auth user
// del cajero SIN tocar la sesión del admin (storageKey distinto, sin persistir).
const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
function clienteTemporal() {
  return createClient(url, anonKey, {
    auth: { storageKey: 'sb-cajero-tmp', persistSession: false, autoRefreshToken: false },
  })
}

export default function Cajeros() {
  const [cajeros, setCajeros] = useState([])
  const [invitaciones, setInvitaciones] = useState([])
  const [msg, setMsg] = useState(null)

  // Invitación
  const [nombreInvite, setNombreInvite] = useState('')
  const [generando, setGenerando] = useState(false)
  const [ultimoLink, setUltimoLink] = useState('')

  // Alta rápida
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [creando, setCreando] = useState(false)

  async function cargar() {
    const [{ data: cj }, { data: inv }] = await Promise.all([
      supabase.from('usuarios').select('id, username, email, rol').eq('rol', 'cajero'),
      supabase.rpc('listar_invitaciones'),
    ])
    setCajeros(cj ?? [])
    setInvitaciones(inv ?? [])
  }
  useEffect(() => { cargar() }, [])

  const linkDe = (token) => `${window.location.origin}/invitacion?token=${token}`

  async function generarInvitacion(e) {
    e.preventDefault()
    setMsg(null); setGenerando(true)
    try {
      const { data: token, error } = await supabase.rpc('crear_invitacion', {
        p_nombre: nombreInvite || null,
      })
      if (error) throw error
      setUltimoLink(linkDe(token))
      setNombreInvite('')
      cargar()
    } catch (err) {
      setMsg({ tipo: 'error', texto: err.message })
    } finally {
      setGenerando(false)
    }
  }

  function compartirWhatsApp(link) {
    const texto = `¡Hola! Te invito a sumarte como cajero en StockAPP. Aceptá la invitación y creá tu cuenta acá:\n${link}`
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank')
  }

  async function copiar(link) {
    try { await navigator.clipboard.writeText(link); setMsg({ tipo: 'ok', texto: 'Link copiado' }) }
    catch { setMsg({ tipo: 'error', texto: 'No se pudo copiar' }) }
  }

  async function cancelarInvitacion(id) {
    const { error } = await supabase.rpc('cancelar_invitacion', { p_id: id })
    if (error) { setMsg({ tipo: 'error', texto: error.message }); return }
    cargar()
  }

  async function crearCajero(e) {
    e.preventDefault()
    setMsg(null); setCreando(true)
    const user = username.trim().toLowerCase()
    const email = usernameAEmail(user)
    const tmp = clienteTemporal()
    try {
      const { data, error } = await tmp.auth.signUp({ email, password })
      if (error) throw error
      if (!data.user) throw new Error('No se pudo crear el usuario')
      const { error: e2 } = await supabase.rpc('crear_cajero', {
        p_uid: data.user.id, p_username: user, p_email: email,
      })
      if (e2) throw e2
      setMsg({ tipo: 'ok', texto: `Cajero "${user}" creado` })
      setUsername(''); setPassword('')
      cargar()
    } catch (err) {
      setMsg({ tipo: 'error', texto: err.message ?? 'Error' })
    } finally {
      await tmp.auth.signOut()
      setCreando(false)
    }
  }

  async function eliminar(uid, label) {
    if (!confirm(`¿Eliminar al cajero "${label}"?`)) return
    const { error } = await supabase.rpc('eliminar_cajero', { p_uid: uid })
    if (error) { setMsg({ tipo: 'error', texto: error.message }); return }
    cargar()
  }

  return (
    <div className="max-w-3xl mx-auto p-4 space-y-5">
      <h1 className="text-2xl font-extrabold text-slate-900">Cajeros</h1>

      {msg && (
        <p className={`text-sm font-medium ${msg.tipo === 'ok' ? 'text-emerald-600' : 'text-rose-600'}`}>
          {msg.texto}
        </p>
      )}

      {/* Invitar por WhatsApp (recomendado) */}
      <div className="bg-white border border-slate-100 rounded-2xl shadow-sm p-5">
        <div className="flex items-center gap-2 mb-1">
          <h2 className="font-bold text-slate-800">Invitar cajero</h2>
          <span className="text-[10px] font-bold uppercase bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">Recomendado</span>
        </div>
        <p className="text-sm text-slate-500 mb-3">
          El cajero crea su propia cuenta con su email. Seguro y sin choques entre negocios.
        </p>
        <form onSubmit={generarInvitacion} className="flex flex-col sm:flex-row gap-2">
          <input value={nombreInvite} onChange={(e) => setNombreInvite(e.target.value)}
            placeholder="Nombre del cajero (opcional)"
            className="flex-1 border border-slate-200 rounded-xl px-3 py-2.5 focus:border-indigo-500 focus:outline-none" />
          <button disabled={generando}
            className="bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-xl px-4 py-2.5 font-semibold shadow-lg shadow-indigo-200 hover:opacity-95 active:scale-[0.99] transition disabled:opacity-50 whitespace-nowrap">
            {generando ? 'Generando…' : '✨ Generar invitación'}
          </button>
        </form>

        {ultimoLink && (
          <div className="mt-3 bg-indigo-50 border border-indigo-100 rounded-xl p-3">
            <p className="text-xs text-slate-500 mb-2 break-all">{ultimoLink}</p>
            <div className="flex gap-2">
              <button onClick={() => compartirWhatsApp(ultimoLink)}
                className="flex-1 bg-[#25D366] text-white rounded-lg py-2 font-semibold text-sm hover:opacity-95">
                🟢 Enviar por WhatsApp
              </button>
              <button onClick={() => copiar(ultimoLink)}
                className="px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium hover:bg-slate-50">
                Copiar
              </button>
            </div>
          </div>
        )}

        {/* Invitaciones pendientes */}
        {invitaciones.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-semibold text-slate-400 uppercase mb-1">Pendientes</p>
            <div className="divide-y divide-slate-100">
              {invitaciones.map((i) => (
                <div key={i.id} className="flex items-center justify-between py-2 gap-2">
                  <span className="text-sm font-medium truncate">{i.nombre || 'Sin nombre'}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button onClick={() => compartirWhatsApp(linkDe(i.token))}
                      className="text-xs text-emerald-600 font-semibold hover:underline">WhatsApp</button>
                    <button onClick={() => copiar(linkDe(i.token))}
                      className="text-xs text-slate-500 hover:underline">Copiar</button>
                    <button onClick={() => cancelarInvitacion(i.id)}
                      className="text-xs text-rose-500 hover:underline">Cancelar</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Alta rápida por usuario */}
      <details className="bg-white border border-slate-100 rounded-2xl shadow-sm p-5">
        <summary className="font-bold text-slate-800 cursor-pointer">Alta rápida (usuario + clave)</summary>
        <p className="text-sm text-slate-500 mt-1 mb-3">
          El cajero entra con un <b>nombre de usuario</b> que vos elegís (sin email).
        </p>
        <form onSubmit={crearCajero} className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
          <div>
            <label className="block text-sm font-medium mb-1">Usuario</label>
            <input value={username} onChange={(e) => setUsername(e.target.value)}
              placeholder="ej: caja1" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 focus:border-indigo-500 focus:outline-none" required
              pattern="[A-Za-z0-9_.\-]+" title="Solo letras, números, . _ -" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Contraseña</label>
            <input type="text" value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder="mín. 6 caracteres" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 focus:border-indigo-500 focus:outline-none"
              required minLength={6} />
          </div>
          <button disabled={creando}
            className="bg-slate-800 text-white rounded-xl px-4 py-2.5 font-semibold hover:bg-slate-900 active:scale-[0.99] transition disabled:opacity-50">
            {creando ? 'Creando…' : 'Crear'}
          </button>
        </form>
      </details>

      {/* Lista de cajeros */}
      <div className="bg-white border border-slate-100 rounded-2xl shadow-sm divide-y divide-slate-100">
        <p className="px-4 pt-3 text-xs font-semibold text-slate-400 uppercase">Cajeros activos</p>
        {cajeros.length === 0 && <p className="p-6 text-center text-slate-400">Aún no hay cajeros.</p>}
        {cajeros.map((c) => (
          <div key={c.id} className="flex items-center justify-between p-3">
            <div className="min-w-0">
              <p className="font-medium truncate">{c.nombre || c.username || c.email}</p>
              {c.username && <p className="text-xs text-slate-400">usuario: {c.username}</p>}
              {!c.username && <p className="text-xs text-slate-400 truncate">{c.email}</p>}
            </div>
            <button onClick={() => eliminar(c.id, c.nombre || c.username || c.email)}
              className="text-sm text-rose-600 hover:underline shrink-0">Eliminar</button>
          </div>
        ))}
      </div>
    </div>
  )
}
