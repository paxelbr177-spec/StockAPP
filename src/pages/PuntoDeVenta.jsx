import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import CamaraEscaner from '../components/CamaraEscaner'

/**
 * PANTALLA C · PUNTO DE VENTA (núcleo del sistema)
 *
 * Flujo del escáner físico:
 *   - El lector de códigos se comporta como un teclado que "teclea" los dígitos
 *     y termina con un Enter.
 *   - El input tiene autofocus PERMANENTE: si pierde el foco, lo recuperamos.
 *   - Al recibir Enter buscamos el producto y:
 *       a) si ya está en el carrito -> cantidad + 1
 *       b) si no está -> se agrega con cantidad 1
 *       c) el input se limpia de inmediato para el siguiente escaneo
 *   - "Finalizar Venta" llama al RPC transaccional finalizar_venta()
 *     que descuenta el stock en bloque de forma atómica.
 */
export default function PuntoDeVenta() {
  const [codigo, setCodigo] = useState('')
  const [carrito, setCarrito] = useState([]) // [{ producto_id, codigo_barras, nombre, precio, cantidad }]
  const [mensaje, setMensaje] = useState(null) // { tipo: 'ok' | 'error', texto }
  const [procesando, setProcesando] = useState(false)
  const [usarCamara, setUsarCamara] = useState(false)
  const [metodoPago, setMetodoPago] = useState('efectivo') // 'efectivo' | 'tarjeta'
  const inputRef = useRef(null)

  // --- Autofocus permanente ---
  useEffect(() => {
    const enfocar = () => inputRef.current?.focus()
    enfocar()
    // Si el usuario hace clic en otro lado, devolvemos el foco al escáner.
    window.addEventListener('click', enfocar)
    return () => window.removeEventListener('click', enfocar)
  }, [])

  const total = useMemo(
    () => carrito.reduce((acc, i) => acc + i.precio * i.cantidad, 0),
    [carrito]
  )

  function agregarAlCarrito(producto) {
    setCarrito((prev) => {
      const idx = prev.findIndex((i) => i.producto_id === producto.id)
      if (idx >= 0) {
        // (a) ya está -> +1
        const copia = [...prev]
        copia[idx] = { ...copia[idx], cantidad: copia[idx].cantidad + 1 }
        return copia
      }
      // (b) nuevo -> cantidad 1
      return [...prev, {
        producto_id: producto.id,
        codigo_barras: producto.codigo_barras,
        nombre: producto.nombre,
        precio: Number(producto.precio),
        cantidad: 1,
      }]
    })
  }

  // Lógica común para teclado/escáner físico y cámara
  async function procesarCodigo(code) {
    const limpio = String(code || '').trim()
    if (!limpio) return

    // Buscamos en la BD (RLS garantiza que solo vemos productos de nuestro negocio)
    const { data, error } = await supabase
      .from('productos')
      .select('id, codigo_barras, nombre, precio, stock')
      .eq('codigo_barras', limpio)
      .maybeSingle()

    if (error || !data) {
      flash('error', `Código no encontrado: ${limpio}`)
      return
    }
    agregarAlCarrito(data)
    flash('ok', `${data.nombre} agregado`)
  }

  function onScan(e) {
    e.preventDefault()
    const code = codigo.trim()
    setCodigo('')          // (c) limpiar SIEMPRE e inmediatamente para el siguiente escaneo
    procesarCodigo(code)
  }

  function onCamara(code) {
    setUsarCamara(false)
    procesarCodigo(code)
    inputRef.current?.focus()
  }

  function cambiarCantidad(producto_id, delta) {
    setCarrito((prev) =>
      prev
        .map((i) => (i.producto_id === producto_id ? { ...i, cantidad: i.cantidad + delta } : i))
        .filter((i) => i.cantidad > 0)
    )
  }

  function quitar(producto_id) {
    setCarrito((prev) => prev.filter((i) => i.producto_id !== producto_id))
  }

  async function finalizarVenta() {
    if (carrito.length === 0) return
    setProcesando(true)
    setMensaje(null)

    // El RPC corre en UNA transacción: valida stock, inserta venta+detalles
    // y descuenta el stock en bloque. Si algo falla, revierte todo.
    const items = carrito.map((i) => ({ producto_id: i.producto_id, cantidad: i.cantidad }))
    const { error } = await supabase.rpc('finalizar_venta', {
      p_items: items, p_metodo_pago: metodoPago,
    })

    setProcesando(false)
    if (error) {
      flash('error', error.message) // p.ej. "Stock insuficiente para X"
      return
    }
    setCarrito([])
    flash('ok', '✅ Venta registrada y stock actualizado')
    inputRef.current?.focus()
  }

  function flash(tipo, texto) {
    setMensaje({ tipo, texto })
    setTimeout(() => setMensaje(null), 2500)
  }

  return (
    <div className="max-w-5xl mx-auto p-4 grid md:grid-cols-[1fr_360px] gap-4 max-md:pb-48">
      {/* Columna izquierda: escáner + carrito */}
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 mb-3">Punto de Venta</h1>

        <form onSubmit={onScan} className="flex gap-2">
          <input
            ref={inputRef}
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            placeholder="🔫 Escaneá un código…"
            autoFocus
            inputMode="numeric"
            className="flex-1 text-lg font-mono border-2 border-indigo-200 rounded-2xl px-4 py-3 bg-white
                       focus:outline-none focus:border-indigo-500 shadow-sm"
          />
          <button type="button" onClick={() => setUsarCamara(true)} title="Escanear con la cámara"
            className="px-4 rounded-2xl border-2 border-indigo-200 bg-white hover:bg-indigo-50 text-2xl shadow-sm active:scale-95 transition">
            📷
          </button>
        </form>

        {usarCamara && <CamaraEscaner onDetectar={onCamara} onCerrar={() => setUsarCamara(false)} />}

        {mensaje && (
          <p className={`mt-2 text-sm font-semibold ${
            mensaje.tipo === 'ok' ? 'text-emerald-600' : 'text-rose-600'}`}>
            {mensaje.texto}
          </p>
        )}

        <div className="mt-4 bg-white border border-slate-100 rounded-2xl divide-y divide-slate-100 shadow-sm overflow-hidden">
          {carrito.length === 0 && (
            <p className="p-10 text-center text-slate-400">🛒 Carrito vacío. Empezá a escanear.</p>
          )}
          {carrito.map((i) => (
            <div key={i.producto_id} className="flex items-center gap-3 p-3">
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-slate-800 truncate">{i.nombre}</p>
                <p className="text-xs text-slate-400 font-mono">${i.precio.toFixed(2)} c/u</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button onClick={() => cambiarCantidad(i.producto_id, -1)}
                  className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold active:scale-95 transition">−</button>
                <span className="w-7 text-center font-bold">{i.cantidad}</span>
                <button onClick={() => cambiarCantidad(i.producto_id, +1)}
                  className="w-9 h-9 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 font-bold active:scale-95 transition">+</button>
              </div>
              <div className="w-20 text-right font-bold text-slate-900">${(i.precio * i.cantidad).toFixed(2)}</div>
              <button onClick={() => quitar(i.producto_id)}
                className="text-rose-400 hover:text-rose-600 text-sm px-1">✕</button>
            </div>
          ))}
        </div>
      </div>

      {/* Total + botón gigante. En móvil queda fijo abajo (sobre la barra de tabs). */}
      <aside className="md:sticky md:top-20 self-start
                        max-md:fixed max-md:inset-x-0 max-md:bottom-[68px] max-md:z-20
                        bg-white border border-slate-100 md:rounded-2xl max-md:rounded-t-3xl
                        p-5 space-y-3 shadow-2xl md:shadow-sm">
        <div className="flex justify-between text-slate-500 text-sm">
          <span>Artículos</span>
          <span className="font-semibold">{carrito.reduce((a, i) => a + i.cantidad, 0)}</span>
        </div>
        <div className="flex justify-between items-baseline">
          <span className="text-slate-500">Total</span>
          <span className="text-3xl font-extrabold text-slate-900">${total.toFixed(2)}</span>
        </div>

        {/* Toggle método de pago */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-2xl">
          <button type="button" onClick={() => setMetodoPago('efectivo')}
            className={`py-2.5 rounded-xl text-sm font-bold transition ${
              metodoPago === 'efectivo'
                ? 'bg-white text-emerald-600 shadow'
                : 'text-slate-500'}`}>
            💵 Efectivo
          </button>
          <button type="button" onClick={() => setMetodoPago('tarjeta')}
            className={`py-2.5 rounded-xl text-sm font-bold transition ${
              metodoPago === 'tarjeta'
                ? 'bg-white text-indigo-600 shadow'
                : 'text-slate-500'}`}>
            💳 Tarjeta
          </button>
        </div>

        <button
          onClick={finalizarVenta}
          disabled={carrito.length === 0 || procesando}
          className="w-full bg-gradient-to-r from-emerald-500 to-green-600 hover:opacity-95 disabled:opacity-40
                     text-white text-xl font-extrabold py-5 rounded-2xl shadow-lg shadow-emerald-200 active:scale-[0.99] transition">
          {procesando ? 'Procesando…' : '✅ FINALIZAR VENTA'}
        </button>
      </aside>
    </div>
  )
}
