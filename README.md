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
- Dominio: `vorek.authentic.lat` (archivo `CNAME`).
