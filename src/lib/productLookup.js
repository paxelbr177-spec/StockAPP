// =====================================================================
//  Lookup de producto por código de barras (GTIN).
//  Estrategia en cascada:
//    1) GS1 Argentina  -> si configuras VITE_GS1_API_URL + VITE_GS1_API_KEY
//    2) Open Food Facts -> gratis, sin key, CORS abierto (funciona ya)
//  Devuelve: { nombre, marca, fuente } o null si no se encontró.
// =====================================================================

const GS1_URL = import.meta.env.VITE_GS1_API_URL
const GS1_KEY = import.meta.env.VITE_GS1_API_KEY

// --- Proveedor 1: GS1 Argentina (requiere membresía + API key) ---
// OJO: el endpoint/estructura exactos dependen de tu contrato con GS1.
// Ajusta el parseo (data.product?.name...) a la respuesta real de tu cuenta.
// Por CORS, lo ideal es proxearlo con una Edge Function; aquí va el intento directo.
async function buscarGS1(codigo) {
  if (!GS1_URL || !GS1_KEY) return null
  try {
    const res = await fetch(`${GS1_URL}/${encodeURIComponent(codigo)}`, {
      headers: { Authorization: `Bearer ${GS1_KEY}`, Accept: 'application/json' },
    })
    if (!res.ok) return null
    const data = await res.json()
    const nombre = data?.product?.name ?? data?.descripcion ?? data?.name
    if (!nombre) return null
    return { nombre, marca: data?.product?.brand ?? data?.marca ?? '', fuente: 'GS1 Argentina' }
  } catch {
    return null // típicamente CORS o red: caemos al siguiente proveedor
  }
}

// --- Proveedor 2: Open Food Facts (gratis, sin key) ---
async function buscarOpenFoodFacts(codigo) {
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(codigo)}.json` +
      `?fields=product_name,product_name_es,brands`
    )
    if (!res.ok) return null
    const data = await res.json()
    if (data.status !== 1) return null
    const p = data.product ?? {}
    const nombre = p.product_name_es || p.product_name
    if (!nombre) return null
    return { nombre, marca: p.brands ?? '', fuente: 'Open Food Facts' }
  } catch {
    return null
  }
}

export async function buscarProductoPorCodigo(codigo) {
  const limpio = String(codigo || '').trim()
  if (!limpio) return null
  return (await buscarGS1(limpio)) || (await buscarOpenFoodFacts(limpio))
}
