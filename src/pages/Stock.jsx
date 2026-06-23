import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../context/AuthContext'
import CamaraEscaner from '../components/CamaraEscaner'
import { buscarProductoPorCodigo } from '../lib/productLookup'

export default function Stock() {
  const { perfil } = useAuth()
  const [productos, setProductos] = useState([])
  const [mostrarForm, setMostrarForm] = useState(false)

  async function cargar() {
    const { data } = await supabase
      .from('productos')
      .select('*')
      .order('nombre')
    setProductos(data ?? [])
  }

  useEffect(() => {
    cargar()

    // ---- TIEMPO REAL ----
    // Escucha cualquier INSERT/UPDATE/DELETE sobre productos de ESTE negocio.
    // Cuando el cajero finaliza una venta (Pantalla C), el stock baja en la BD
    // y este canal refresca la tabla sin recargar la página.
    if (!perfil?.negocio_id) return
    const canal = supabase
      .channel('stock-productos')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'productos',
          filter: `negocio_id=eq.${perfil.negocio_id}`,
        },
        (payload) => {
          setProductos((prev) => {
            if (payload.eventType === 'INSERT') return [...prev, payload.new].sort((a, b) => a.nombre.localeCompare(b.nombre))
            if (payload.eventType === 'DELETE') return prev.filter((p) => p.id !== payload.old.id)
            return prev.map((p) => (p.id === payload.new.id ? payload.new : p)) // UPDATE
          })
        }
      )
      .subscribe()

    return () => supabase.removeChannel(canal)
  }, [perfil?.negocio_id])

  // Botones rápidos (+) / (-). Optimista: la fila se actualizará igual vía Realtime.
  async function ajustarStock(producto, delta) {
    const nuevo = Math.max(0, producto.stock + delta)
    await supabase.from('productos').update({ stock: nuevo }).eq('id', producto.id)
  }

  return (
    <div className="max-w-6xl mx-auto p-4">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-extrabold text-slate-900">Control de Stock</h1>
        <button onClick={() => setMostrarForm(true)}
          className="bg-gradient-to-r from-indigo-600 to-violet-600 text-white px-4 py-2.5 rounded-xl
                     font-semibold shadow-lg shadow-indigo-200 hover:opacity-95 active:scale-[0.99] transition
                     whitespace-nowrap">
          <span className="hidden sm:inline">+ Registrar Producto</span>
          <span className="sm:hidden text-lg">+</span>
        </button>
      </div>

      {/* Alerta de stock bajo (stock <= stock_minimo) */}
      {productos.some((p) => p.stock <= p.stock_minimo) && (
        <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          ⚠️ <b>{productos.filter((p) => p.stock <= p.stock_minimo).length}</b> producto(s) en stock bajo:{' '}
          {productos.filter((p) => p.stock <= p.stock_minimo).map((p) => p.nombre).join(', ')}
        </div>
      )}

      {/* Lista de productos en tarjetas (responsive) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {productos.map((p) => {
          const bajo = p.stock <= p.stock_minimo
          return (
            <div key={p.id}
              className={`bg-white rounded-2xl border p-4 shadow-sm flex flex-col gap-3 ${
                bajo ? 'border-amber-300' : 'border-slate-100'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 truncate">{p.nombre}</p>
                  <p className="text-xs text-slate-400 font-mono truncate">{p.codigo_barras}</p>
                </div>
                <span className="text-indigo-600 font-bold whitespace-nowrap">${Number(p.precio).toFixed(2)}</span>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className={`grid place-items-center min-w-[3.5rem] rounded-full px-3 py-1.5 font-extrabold text-lg ${
                    bajo ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                    {p.stock}
                  </span>
                  {bajo && <span className="text-[10px] font-bold text-amber-600 uppercase">Bajo</span>}
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => ajustarStock(p, -1)}
                    className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-xl font-bold text-slate-700 active:scale-95 transition">−</button>
                  <button onClick={() => ajustarStock(p, +1)}
                    className="w-11 h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xl font-bold text-white active:scale-95 transition">+</button>
                </div>
              </div>
            </div>
          )
        })}
        {productos.length === 0 && (
          <div className="col-span-full bg-white rounded-2xl border border-slate-100 py-12 text-center text-slate-400">
            Sin productos. Registrá el primero.
          </div>
        )}
      </div>

      {mostrarForm && (
        <FormProducto
          negocioId={perfil.negocio_id}
          onCerrar={() => setMostrarForm(false)}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------
// Formulario de alta con captura de ESCÁNER en el campo "Código de barras".
// El lector físico actúa como teclado: teclea los dígitos y envía Enter.
// Capturamos ese Enter para pasar el foco al nombre automáticamente.
// ---------------------------------------------------------------------
function FormProducto({ negocioId, onCerrar }) {
  const [form, setForm] = useState({
    codigo_barras: '', nombre: '', precio: '', stock: '', stock_minimo: '',
  })
  const [error, setError] = useState('')
  const [usarCamara, setUsarCamara] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const [fuente, setFuente] = useState('') // de dónde salió el nombre autocompletado
  const refCodigo = useRef(null)
  const refNombre = useRef(null)

  useEffect(() => { refCodigo.current?.focus() }, [])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  // Con el código capturado, intenta autocompletar el nombre desde GS1 / Open Food Facts.
  async function autocompletar(codigo) {
    setFuente(''); setBuscando(true)
    const info = await buscarProductoPorCodigo(codigo)
    setBuscando(false)
    if (info?.nombre) {
      const nombre = info.marca ? `${info.nombre} (${info.marca})` : info.nombre
      setForm((f) => ({ ...f, nombre }))
      setFuente(info.fuente)
      refNombre.current?.focus()
    } else {
      refNombre.current?.focus() // no encontrado: completar a mano
    }
  }

  function onKeyDownCodigo(e) {
    if (e.key === 'Enter') {
      e.preventDefault()                 // el escáner manda Enter: NO enviamos el form
      if (form.codigo_barras.trim()) autocompletar(form.codigo_barras.trim())
    }
  }

  // Llamado por la cámara al detectar un código
  function onCamara(codigo) {
    setUsarCamara(false)
    setForm((f) => ({ ...f, codigo_barras: codigo }))
    autocompletar(codigo)
  }

  async function guardar(e) {
    e.preventDefault()
    setError('')
    const { error } = await supabase.from('productos').insert({
      negocio_id: negocioId,
      codigo_barras: form.codigo_barras.trim(),
      nombre: form.nombre.trim(),
      precio: Number(form.precio || 0),
      stock: parseInt(form.stock || '0', 10),
      stock_minimo: parseInt(form.stock_minimo || '0', 10),
    })
    if (error) { setError(error.message); return }
    onCerrar() // Realtime insertará la fila en la tabla automáticamente
  }

  return (
    <div className="fixed inset-0 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
      <form onSubmit={guardar}
        className="bg-white w-full max-w-md space-y-3 p-6 rounded-t-3xl sm:rounded-3xl shadow-2xl
                   max-h-[92vh] overflow-y-auto">
        <h2 className="text-lg font-bold text-slate-900">Nuevo producto</h2>

        <label className="block text-sm font-semibold text-slate-700">Código de barras</label>
        <div className="flex gap-2">
          <input ref={refCodigo} value={form.codigo_barras} onChange={set('codigo_barras')}
            onKeyDown={onKeyDownCodigo} placeholder="Escaneá, tecleá o usá la cámara…"
            className="flex-1 border border-slate-200 rounded-xl px-3 py-2.5 font-mono focus:border-indigo-500 focus:outline-none" required />
          <button type="button" onClick={() => setUsarCamara(true)} title="Escanear con la cámara"
            className="px-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xl">📷</button>
        </div>

        <div>
          <input ref={refNombre} value={form.nombre} onChange={set('nombre')}
            placeholder="Nombre" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 focus:border-indigo-500 focus:outline-none" required />
          {buscando && <p className="text-xs text-slate-400 mt-1">Buscando datos del producto…</p>}
          {fuente && <p className="text-xs text-emerald-600 mt-1 font-medium">✓ Autocompletado desde {fuente}</p>}
        </div>

        {usarCamara && <CamaraEscaner onDetectar={onCamara} onCerrar={() => setUsarCamara(false)} />}

        <div className="grid grid-cols-3 gap-2">
          <input value={form.precio} onChange={set('precio')} type="number" step="0.01"
            placeholder="Precio" className="border border-slate-200 rounded-xl px-3 py-2.5 focus:border-indigo-500 focus:outline-none" />
          <input value={form.stock} onChange={set('stock')} type="number"
            placeholder="Stock" className="border border-slate-200 rounded-xl px-3 py-2.5 focus:border-indigo-500 focus:outline-none" />
          <input value={form.stock_minimo} onChange={set('stock_minimo')} type="number"
            placeholder="Stock mín." className="border border-slate-200 rounded-xl px-3 py-2.5 focus:border-indigo-500 focus:outline-none" />
        </div>

        {error && <p className="text-sm text-rose-600">{error}</p>}

        <div className="flex gap-2 justify-end pt-2">
          <button type="button" onClick={onCerrar}
            className="px-4 py-2.5 rounded-xl border border-slate-200 font-medium hover:bg-slate-50">Cancelar</button>
          <button className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-semibold shadow-lg shadow-indigo-200">Guardar</button>
        </div>
      </form>
    </div>
  )
}
