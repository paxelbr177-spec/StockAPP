# StockAPP · Multi-Tenant + Realtime + Escáner

Sistema de gestión de stock en tiempo real para múltiples negocios (SaaS),
con punto de venta por código de barras. **React + Vite + Tailwind + Supabase.**
Mobile-first e instalable como app (PWA).

## Instalar como app (PWA / APK)

La app ya es una **PWA instalable**:
- **Android/iPhone:** abrí la web en el navegador → menú → *"Agregar a pantalla de inicio"*.
  Se abre a pantalla completa, con ícono propio, como una app nativa.
- **APK para Google Play:** usá [PWABuilder](https://www.pwabuilder.com/) o Bubblewrap
  para empaquetar la PWA como **TWA** (genera el `.apk`/`.aab`). Alternativa con más
  control: envolver con [Capacitor](https://capacitorjs.com/).
- **Requisitos:** la PWA necesita **HTTPS** (Vercel/Netlify lo dan gratis). Para
  instalabilidad estricta de Play Store conviene agregar íconos PNG 192×192 y 512×512
  (hoy se usa `public/icon.svg`).

## Puesta en marcha

1. **Crea el proyecto en Supabase** y abre el *SQL Editor*.
2. Pega y ejecuta `supabase/migrations/0001_init.sql` (crea tablas, RLS,
   funciones transaccionales y activa Realtime).
3. En *Project Settings → API* copia la URL y la `anon public key`.
4. En la raíz del proyecto:
   ```bash
   cp .env.example .env   # y rellena VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
   npm install
   npm run dev
   ```
5. Abre la app, pulsa **"¿Negocio nuevo? Regístrate"**, crea tu negocio
   (quedas como `admin`), y empieza a cargar productos.

> Para probar Realtime: abre **/stock** en una pestaña y **/ventas** en otra.
> Finaliza una venta y verás bajar el stock en la pantalla de Stock sin recargar.

## Estructura de archivos

```
stock-mvp/
├─ supabase/
│  └─ migrations/
│     └─ 0001_init.sql        # Tablas + RLS + auth_negocio_id() + finalizar_venta()
├─ src/
│  ├─ lib/
│  │  └─ supabaseClient.js    # cliente Supabase
│  ├─ context/
│  │  └─ AuthContext.jsx      # sesión + perfil (negocio_id, rol)
│  ├─ pages/
│  │  ├─ Login.jsx            # Pantalla A · login / registro de negocio
│  │  ├─ Stock.jsx            # Pantalla B · tabla + (+/-) + alta + Realtime
│  │  └─ PuntoDeVenta.jsx     # Pantalla C · escáner + carrito + venta atómica
│  ├─ App.jsx                 # rutas + nav + ProtectedRoute (admin/cajero)
│  ├─ main.jsx
│  └─ index.css
├─ index.html
├─ package.json
├─ vite.config.js
├─ tailwind.config.js
├─ postcss.config.js
└─ .env.example
```

## Decisiones de arquitectura

- **Aislamiento multi-tenant** vía RLS: cada fila se filtra por
  `negocio_id = auth_negocio_id()`. Esa función es `SECURITY DEFINER` para
  resolver el `negocio_id` del usuario sin recursión en las políticas.
- **Ventas atómicas**: `finalizar_venta(jsonb)` corre en una sola transacción,
  bloquea filas con `FOR UPDATE` (evita carreras entre cajeros) y revierte todo
  si falta stock.
- **Tiempo real**: canal `postgres_changes` sobre `productos` filtrado por
  `negocio_id`; la Pantalla B se sincroniza sola.

## Siguientes pasos sugeridos (post-MVP)
- Invitar cajeros (rol `cajero`) al negocio desde un panel de admin.
- Historial de ventas y reportes (la tabla `ventas`/`detalles_venta` ya lo soporta).
- Alertas de stock bajo (`stock <= stock_minimo`).
