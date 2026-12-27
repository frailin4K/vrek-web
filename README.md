# VREK Web

Sitio oficial de VREK: descargas públicas de Android y Windows, cuenta web
sincronizada con la aplicación y portal de desarrolladores.

- Las descargas públicas leen los manifiestos estables y beta de Android y PC.
- Admin y Dev no aparecen en descargas públicas: viven en el portal de
  desarrolladores, con acceso según el rol de la cuenta.
- La cuenta usa Supabase Auth y las tablas reales de VREK, protegidas por RLS:
  perfiles, biblioteca, historial, progreso, búsquedas, ajustes y extras.
- Solo se incluye la clave publicable de Supabase, pensada para clientes web.
  No hay claves de servicio ni secretos.
- Hosting: GitHub Pages, rama `main`, raíz.
- Dominio: `vorek.lat` (archivo `CNAME`).

## Disponibilidad del catálogo web

TMDB aporta metadatos, pero **no** determina por sí solo que un título se
pueda ver. La Edge Function `catalogo` aplica una comprobación propia y
fail-closed antes de entregar Inicio, búsqueda, páginas siguientes y detalle:

1. El título ya debe haberse estrenado y tener título y póster.
2. Debe existir un proveedor oficial para República Dominicana (`DO`) en
   TMDB `watch/providers` (datos de JustWatch): suscripción, gratis, con
   anuncios, alquiler o compra.
3. Una serie además debe tener temporadas con episodios según TMDB.
4. Si la comprobación falla o no hay proveedor, el título no entra al
   catálogo web ni se presenta como disponible.

El detalle enlaza a «Dónde ver» con el proveedor oficial verificado. La web
no se conecta a fuentes privadas o restringidas de reproducción de VREK PC.
