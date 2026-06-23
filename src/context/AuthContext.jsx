import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [perfil, setPerfil] = useState(null) // fila de public.usuarios (negocio_id, rol)
  const [cargando, setCargando] = useState(true)
  const [perfilCargando, setPerfilCargando] = useState(true)

  // Carga el perfil del negocio del usuario logueado
  async function cargarPerfil(uid) {
    setPerfilCargando(true)
    if (!uid) { setPerfil(null); setPerfilCargando(false); return }
    const { data } = await supabase
      .from('usuarios')
      .select('id, negocio_id, email, username, rol')
      .eq('id', uid)
      .maybeSingle()
    setPerfil(data ?? null)
    setPerfilCargando(false)
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await cargarPerfil(data.session?.user?.id)
      setCargando(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange(async (_e, s) => {
      setSession(s)
      await cargarPerfil(s?.user?.id)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const value = {
    session,
    user: session?.user ?? null,
    perfil,
    cargando,
    perfilCargando,
    recargarPerfil: () => cargarPerfil(session?.user?.id),
    logout: () => supabase.auth.signOut(),
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
