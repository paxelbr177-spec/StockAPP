// Dominio sintético para el "email" interno de los cajeros.
// El cajero NUNCA ve esto: entra con su usuario + contraseña, y nosotros
// traducimos usuario -> usuario@DOMINIO para Supabase Auth (que usa email).
export const CAJERO_EMAIL_DOMAIN = 'cajeros.stock.local'

export const usernameAEmail = (username) =>
  `${username.trim().toLowerCase()}@${CAJERO_EMAIL_DOMAIN}`
