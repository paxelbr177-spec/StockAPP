import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

export default function HistorialVentas() {
  const [ventas, setVentas] = useState([])
  const [abierta, setAbierta] = useState(null) // id de venta expandida
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    (async () => {
      // RLS ya limita a las ventas de mi negocio.
      const { data } = await supabase
        .from('ventas')
        .select(`
          id, total, creado_en,
          usuarios ( username, email ),
          detalles_venta ( cantidad, precio_unitario, productos ( nombre, codigo_barras ) )
        `)
        .order('creado_en', { ascending: false })
        .limit(100)
      setVentas(data ?? [])
      setCargando(false)
    })()
  }, [])

  const totalDia = ventas
    .filter(v => new Date(v.creado_en).toDateString() === new Date().toDateString())
    .reduce((a, v) => a + Number(v.total), 0)

  if (cargando) return <div className="p-10 text-center text-gray-400">Cargando ventas…</div>

  return (
    <div className="max-w-4xl mx-auto p-4">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold text-gray-900">Historial de Ventas</h1>
        <div className="text-right">
          <p className="text-xs text-gray-500">Vendido hoy</p>
          <p className="text-xl font-bold text-green-600">${totalDia.toFixed(2)}</p>
        </div>
      </div>

      <div className="bg-white border rounded-xl divide-y">
        {ventas.length === 0 && <p className="p-8 text-center text-gray-400">Todavía no hay ventas.</p>}
        {ventas.map(v => {
          const fecha = new Date(v.creado_en)
          const cajero = v.usuarios?.username || v.usuarios?.email || '—'
          const items = v.detalles_venta?.reduce((a, d) => a + d.cantidad, 0) ?? 0
          const expandida = abierta === v.id
          return (
            <div key={v.id}>
              <button onClick={() => setAbierta(expandida ? null : v.id)}
                className="w-full flex items-center gap-4 p-3 text-left hover:bg-gray-50">
                <div className="flex-1">
                  <p className="font-medium">{fecha.toLocaleString('es-AR')}</p>
                  <p className="text-xs text-gray-500">{cajero} · {items} artículo(s)</p>
                </div>
                <span className="font-bold">${Number(v.total).toFixed(2)}</span>
                <span className="text-gray-400">{expandida ? '▲' : '▼'}</span>
              </button>
              {expandida && (
                <div className="bg-gray-50 px-4 pb-3">
                  <table className="w-full text-sm">
                    <tbody>
                      {v.detalles_venta?.map((d, i) => (
                        <tr key={i} className="border-t border-gray-200">
                          <td className="py-1.5">{d.productos?.nombre ?? 'Producto eliminado'}</td>
                          <td className="py-1.5 text-center text-gray-500">x{d.cantidad}</td>
                          <td className="py-1.5 text-right">
                            ${(d.cantidad * Number(d.precio_unitario)).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
