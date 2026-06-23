import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

const PERIODOS = [
  { key: 'hoy', label: 'Hoy' },
  { key: 'semana', label: 'Semana' },
  { key: 'mes', label: 'Mes' },
  { key: 'semestre', label: '6 meses' },
  { key: 'anio', label: '1 año' },
]

// Calcula el rango [desde, hasta) según el período elegido.
function rango(periodo) {
  const ahora = new Date()
  const hasta = new Date(ahora.getTime() + 1000)
  const desde = new Date(ahora)
  if (periodo === 'hoy') desde.setHours(0, 0, 0, 0)
  else if (periodo === 'semana') desde.setDate(desde.getDate() - 7)
  else if (periodo === 'mes') desde.setMonth(desde.getMonth() - 1)
  else if (periodo === 'semestre') desde.setMonth(desde.getMonth() - 6)
  else if (periodo === 'anio') desde.setFullYear(desde.getFullYear() - 1)
  return { desde: desde.toISOString(), hasta: hasta.toISOString() }
}

const fmt = (n) => `$${Number(n || 0).toFixed(2)}`
const csvCampo = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`

export default function Caja() {
  const [periodo, setPeriodo] = useState('hoy')
  const [data, setData] = useState(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    let activo = true
    setCargando(true)
    const { desde, hasta } = rango(periodo)
    supabase.rpc('caja_resumen', { p_desde: desde, p_hasta: hasta }).then(({ data, error }) => {
      if (!activo) return
      setData(error ? null : data)
      setCargando(false)
    })
    return () => { activo = false }
  }, [periodo])

  function descargarCSV() {
    if (!data) return
    const label = PERIODOS.find((p) => p.key === periodo)?.label ?? periodo
    const L = []
    L.push(`StockAPP - Reporte de caja (${label})`)
    L.push('')
    L.push('Resumen,Monto')
    L.push(`Efectivo,${Number(data.efectivo).toFixed(2)}`)
    L.push(`Tarjeta,${Number(data.tarjeta).toFixed(2)}`)
    L.push(`Total,${Number(data.total).toFixed(2)}`)
    L.push(`Cantidad de ventas,${data.num_ventas}`)
    L.push('')
    L.push('Movimientos por cajero')
    L.push('Cajero,N ventas,Efectivo,Tarjeta,Total')
    ;(data.por_cajero || []).forEach((c) =>
      L.push([csvCampo(c.cajero), c.num_ventas, Number(c.efectivo).toFixed(2),
        Number(c.tarjeta).toFixed(2), Number(c.total).toFixed(2)].join(',')))
    L.push('')
    L.push('Productos vendidos')
    L.push('Producto,Cantidad,Monto')
    ;(data.productos || []).forEach((p) =>
      L.push([csvCampo(p.producto), p.cantidad, Number(p.monto).toFixed(2)].join(',')))

    const blob = new Blob(['﻿' + L.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `reporte-caja-${periodo}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="max-w-4xl mx-auto p-4">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-extrabold text-slate-900">Caja</h1>
        <button onClick={descargarCSV} disabled={!data || data.num_ventas === 0}
          className="bg-gradient-to-r from-emerald-500 to-green-600 text-white px-4 py-2.5 rounded-xl
                     font-semibold shadow-lg shadow-emerald-200 hover:opacity-95 active:scale-[0.99]
                     transition disabled:opacity-40 whitespace-nowrap text-sm">
          ⬇️ Descargar reporte
        </button>
      </div>

      {/* Selector de período */}
      <div className="flex gap-1 p-1 bg-slate-100 rounded-2xl mb-4 overflow-x-auto">
        {PERIODOS.map((p) => (
          <button key={p.key} onClick={() => setPeriodo(p.key)}
            className={`flex-1 whitespace-nowrap px-3 py-2 rounded-xl text-sm font-bold transition ${
              periodo === p.key ? 'bg-white text-indigo-600 shadow' : 'text-slate-500'}`}>
            {p.label}
          </button>
        ))}
      </div>

      {cargando ? (
        <div className="py-16 text-center text-slate-400 animate-pulse">Cargando reporte…</div>
      ) : !data ? (
        <div className="py-16 text-center text-rose-500">No se pudo cargar el reporte.</div>
      ) : (
        <div className="space-y-4">
          {/* Tarjetas de totales */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card titulo="💵 Efectivo" valor={fmt(data.efectivo)} color="emerald" />
            <Card titulo="💳 Tarjeta" valor={fmt(data.tarjeta)} color="indigo" />
            <Card titulo="Total" valor={fmt(data.total)} color="violet" />
            <Card titulo="Ventas" valor={data.num_ventas} color="slate" />
          </div>

          {/* Movimientos por cajero */}
          <Seccion titulo="Movimientos por cajero">
            {(data.por_cajero || []).length === 0
              ? <Vacio texto="Sin ventas en este período." />
              : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-slate-400 text-left">
                      <tr>
                        <th className="py-2 px-3 font-medium">Cajero</th>
                        <th className="py-2 px-3 font-medium text-center">Ventas</th>
                        <th className="py-2 px-3 font-medium text-right">Efectivo</th>
                        <th className="py-2 px-3 font-medium text-right">Tarjeta</th>
                        <th className="py-2 px-3 font-medium text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.por_cajero.map((c, i) => (
                        <tr key={i} className="border-t border-slate-100">
                          <td className="py-2 px-3 font-medium truncate max-w-[10rem]">{c.cajero}</td>
                          <td className="py-2 px-3 text-center text-slate-500">{c.num_ventas}</td>
                          <td className="py-2 px-3 text-right text-emerald-600">{fmt(c.efectivo)}</td>
                          <td className="py-2 px-3 text-right text-indigo-600">{fmt(c.tarjeta)}</td>
                          <td className="py-2 px-3 text-right font-bold">{fmt(c.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
          </Seccion>

          {/* Productos vendidos */}
          <Seccion titulo="Productos vendidos">
            {(data.productos || []).length === 0
              ? <Vacio texto="Sin productos vendidos." />
              : (
                <div className="divide-y divide-slate-100">
                  {data.productos.map((p, i) => (
                    <div key={i} className="flex items-center justify-between py-2.5">
                      <span className="font-medium truncate pr-2">{p.producto}</span>
                      <div className="flex items-center gap-4 shrink-0">
                        <span className="text-sm bg-indigo-50 text-indigo-700 font-bold px-2.5 py-0.5 rounded-full">
                          {p.cantidad} u
                        </span>
                        <span className="font-bold text-slate-700 w-20 text-right">{fmt(p.monto)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
          </Seccion>
        </div>
      )}
    </div>
  )
}

const COLORS = {
  emerald: 'from-emerald-50 to-emerald-100 text-emerald-700',
  indigo: 'from-indigo-50 to-indigo-100 text-indigo-700',
  violet: 'from-violet-50 to-violet-100 text-violet-700',
  slate: 'from-slate-50 to-slate-100 text-slate-700',
}
function Card({ titulo, valor, color }) {
  return (
    <div className={`rounded-2xl p-4 bg-gradient-to-br ${COLORS[color]} border border-white`}>
      <p className="text-xs font-semibold opacity-80">{titulo}</p>
      <p className="text-xl font-extrabold mt-1">{valor}</p>
    </div>
  )
}
function Seccion({ titulo, children }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
      <h2 className="font-bold text-slate-800 mb-2">{titulo}</h2>
      {children}
    </div>
  )
}
function Vacio({ texto }) {
  return <p className="py-6 text-center text-slate-400 text-sm">{texto}</p>
}
