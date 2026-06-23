import { useEffect, useRef, useState } from 'react'
import { BrowserMultiFormatReader } from '@zxing/browser'

/**
 * Escáner de códigos de barras con la CÁMARA del teléfono/PC.
 * Usa la cámara trasera (facingMode: environment) y, al detectar un código,
 * llama onDetectar(codigo) una sola vez y se cierra.
 *
 * Requiere contexto seguro: funciona en https:// y en localhost.
 */
export default function CamaraEscaner({ onDetectar, onCerrar }) {
  const videoRef = useRef(null)
  const controlsRef = useRef(null)
  const yaDetectado = useRef(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const reader = new BrowserMultiFormatReader()

    reader
      .decodeFromConstraints(
        { video: { facingMode: 'environment' } },
        videoRef.current,
        (result, _err, controls) => {
          controlsRef.current = controls
          if (result && !yaDetectado.current) {
            yaDetectado.current = true
            controls.stop()
            onDetectar(result.getText())
          }
        }
      )
      .catch((e) => {
        setError(
          e?.name === 'NotAllowedError'
            ? 'Permiso de cámara denegado.'
            : 'No se pudo acceder a la cámara (¿estás en https o localhost?).'
        )
      })

    return () => controlsRef.current?.stop()
  }, [onDetectar])

  return (
    <div className="fixed inset-0 bg-black/80 flex flex-col items-center justify-center z-[60] p-4">
      <div className="bg-white rounded-2xl overflow-hidden w-full max-w-md">
        <div className="relative bg-black aspect-square">
          <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
          {/* Mira de apuntado */}
          <div className="absolute inset-8 border-2 border-green-400/80 rounded-xl pointer-events-none" />
        </div>
        <div className="p-4">
          {error
            ? <p className="text-sm text-red-600">{error}</p>
            : <p className="text-sm text-gray-600 text-center">Apuntá la cámara al código de barras…</p>}
          <button onClick={onCerrar}
            className="mt-3 w-full border rounded-lg py-2 font-medium hover:bg-gray-50">
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}
