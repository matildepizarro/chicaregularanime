## 1.5.1

### Contador de carga del capítulo
- Mientras se resuelve el enlace directo, el reproductor muestra "Cargando el capítulo…" con segundos transcurridos, barra de progreso y el tiempo que falta.
- La estimación sale del historial de cada servidor (últimas 5 resoluciones, guardado en `localStorage`). La primera vez se indica un rango de 20 a 60 s.
- Corrección: en 1.5.0 la espera solo mostraba "Conectando…" y el iframe de respaldo no aparecía. Ahora el iframe se usa solo si la resolución falla o supera 60 s.

## 1.5.0

### Bloqueo de publicidad y popups
- **Reproductor de proveedores (`docs/app.js` y `public/app.js`):** el iframe usa `sandbox` sin `allow-popups` ni `allow-top-navigation`. Los anuncios que abren pestañas o redirigen la página al hacer clic en el video quedan bloqueados. El video sigue funcionando (`allow-scripts`, `allow-same-origin`, `allow-forms`, `allow-presentation`).
- **Política de contenido (CSP) en `docs/index.html`:** restringe scripts, estilos, fuentes y workers a los orígenes necesarios. Impide que se inyecten scripts externos en la página principal.
- Prueba: `pestañas antes/después` con y sin sandbox. Con sandbox, el clic no abre ventanas; sin sandbox, sí. Verificado en Chromium.

### Limitaciones
- Los anuncios dibujados dentro del propio reproductor del proveedor (banners, pre-roll) están en su contenido de otro dominio y no se pueden eliminar desde esta página. Para ocultarlos se necesita un bloqueador en el navegador (uBlock Origin).
- Algún proveedor podría dejar de funcionar si necesita navegar la página completa; en ese caso el botón "Abrir en otra pestaña" sigue disponible.

## 1.4.2

### Servidor HLS retirado
- `buildExcludedTokens` excluye siempre el servidor `hls` (zilla), igual que Mega sin `includeMega`. Ningún cliente vuelve a recibirlo en `/episode`.
- `docs/app.js`: eliminada la rama especial de zilla (aviso "no permite insertarse" y resolución dedicada).
- Se mantiene la reproducción HLS (`.m3u8`) para los demás servidores, que se entrega por el proxy firmado.
- Pruebas: `tests/unit/no-hls-servers.test.js` (2 pruebas). Total: 49.

## 1.4.1

### Reproductor atascado en "Conectando con el servidor…"
- **Causa:** el reproductor esperaba hasta 45 s a `/resolve` antes de mostrar nada. UPNShare no tiene resolutor propio: el backend caía a Puppeteer (abre Chromium, espera `networkidle2` y hace clics), que en Render suele tardar más de 45 s. Mientras tanto la pantalla seguía en "Conectando".
- **Backend:** nuevo resolutor estático `resolveWithStaticHtml`. Descarga el HTML del embed con Referer (timeout 8 s) y busca la fuente en patrones de JW Player (`file:"…m3u8"`, `sources:[…]`, URLs sueltas, JSON con `\/`). Se ejecuta antes de yt-dlp y Puppeteer, que quedan como respaldo.
- **Frontend (`docs/app.js`):** si la resolución no responde en 12 s se muestra el reproductor del proveedor de inmediato; la resolución sigue en segundo plano y, si entrega el stream directo, cambia el reproductor. Un contador (`serverToken`) evita que una respuesta antigua reemplace al servidor elegido después.
- Pruebas: `tests/unit/static-embed.test.js` (4 pruebas). Total: 47.

## 1.4.0

### Sitio público (docs/, GitHub Pages)
- Rediseño con estética profesional oscura y acentos rosas kawaii, inspirada en catálogos de anime de alto nivel.
- **Hero con carrusel** de destacados: título, tipo, año, estado, géneros y sinopsis; flechas, puntos, autoavance y botón "Sorpréndeme".
- **Barra A–Z** para filtrar por letra inicial (incluye "#").
- **Filtros**: tipo, género (consulta a la API), año y estado; orden por título o año; botón "Limpiar".
- Contador de resultados que refleja los filtros activos.
- Detalle y reproductor con la nueva presentación; se mantienen favoritos, búsqueda, cargar más, episodios y servidores.
- Corrección: el enlace de "Sorpréndeme" se restauró (un error al rediseñar impedía inicializar la página).
- Corrección: "Limpiar" sale del modo búsqueda y vuelve al catálogo.
- Corrección: normalización de acentos en el filtro por letra.

# Changelog

## 1.3.1

### Reproducción (corrige "ningún servidor funciona")
- **Causa:** el navegador pedía directamente el `.mp4` o `.m3u8` del proveedor. Los proveedores exigen el header `Referer` (que el navegador no puede fijar) y no envían `Access-Control-Allow-Origin`, así que respondían `403` y el video no cargaba.
- **Nuevo proxy de streams** `GET /api/v1/anime/stream`: el backend pide el video con el `Referer` correcto, reenvía los bytes con CORS y soporta `Range` para poder adelantar. Las playlists HLS se reescriben para que segmentos y claves también pasen por el proxy.
- **Seguridad:** cada URL proxeada lleva una firma HMAC emitida por `/resolve` (`STREAM_PROXY_SECRET`). Sin firma válida no es un proxy abierto. Cada redirección se valida contra SSRF.
- `/resolve` devuelve `proxyStreamUrl` siempre (o usa `MEDIA_PROXY_URL` si está configurado).
- El servidor HLS (zilla) ahora intenta reproducirse directamente antes de mostrar el aviso de "no permite insertarse".
- Se quitaron de `allow` del iframe las funciones no soportadas (`encrypted-media`) que generaban las advertencias de consola.
- Nuevas pruebas: `tests/unit/stream-proxy.test.js` (8 pruebas, con un servidor de video falso que exige Referer). Total: 43 pruebas.

### Despliegue
- Backend (Render): añadir la variable `STREAM_PROXY_SECRET` (en un Blueprint nuevo `render.yaml` la genera sola).
- Frontend (GitHub Pages): publicar `docs/` actualizado.

## 1.3.0

### Interfaz (public/)
- Rediseño completo con estilo **kawaii rosa pastel**: paleta de rosas y lilas, tipografías Fredoka (títulos) y Nunito (texto), tarjetas redondeadas con borde blanco tipo pegatina, fondo decorativo y animaciones suaves.
- Navegación lateral en tarjeta flotante que pasa a barra superior en móvil.
- Tarjetas de anime con etiquetas, esqueletos de carga con brillo, y banner del detalle con póster inclinado.
- Reproductor con marco redondeado, controles en pastillas y lista de servidores con estados (activo, probando, fallido).
- Respeta `prefers-reduced-motion` y mantiene todos los IDs, clases y estados que usa `app.js`.
- Ajuste de estilos inline de mensajes de error a la nueva paleta.
- Todas las funciones se conservan: catálogo con scroll infinito, búsqueda, filtros por género, tendencias, detalle, episodios, reproductor con HLS, resolución multi-servidor, iframe de respaldo y botones anterior/siguiente/catálogo/externo.

## 1.2.0

### Seguridad (crítico)
- **Ejecución remota de código eliminada.** `streamtape.resolver.js` usaba `eval()` sobre un script de una página externa, y `animeav1`, `jkanime` y `tioanime` evaluaban HTML remoto con `vm.runInNewContext`, que no es un sandbox en Node.js. Se reemplazó por `src/utils/safe-eval.js`, un evaluador que solo acepta literales, concatenación de cadenas y `slice/substring/substr`.
- **SSRF en `/info`, `/episode` y en las descargas.** Una URL de un host desconocido caía en AnimeAV1 y el servidor la solicitaba. Ahora solo se aceptan URLs de los proveedores de la lista blanca (respuesta `400` en otro caso).
- **SSRF por redirecciones en `/image-proxy`.** Las redirecciones se seguían sin validar el destino final. Ahora cada salto se valida con `assertSafePublicUrlAsync` (máximo 3 saltos).
- **SSRF en `/resolve`.** Cada URL y cada enlace resuelto se validan antes de tocar la red o el navegador. Máximo 10 URLs por solicitud.
- **XSS en el frontend público (`public/app.js`).** Títulos, tipos, proveedores, nombres de servidor y episodios provenientes de terceros se escapan antes de insertarse en el DOM. Los iframes solo cargan URLs `http(s)`.
- **API key fuera de los logs.** Morgan registraba `?apiKey=...` completo; ahora se redacta. Las imágenes del frontend ya no llevan la API key en la URL (el proxy de imágenes es público).

### Calidad y mantenimiento
- Eliminado el `require` sin uso de `vm` en `tioanime.service.js`.
- Dockerfile: `npm ci --omit=dev` sin `2>/dev/null || npm install`; los fallos de instalación ya no se ocultan.
- Añadido `package-lock.json` para builds reproducibles.
- Eliminadas dependencias sin uso (`prompts`, `cli-progress`).
- Añadido `.gitignore` (node_modules, downloads, .env, rust/target).
- Eliminado el archivo de trabajo `jkanime.txt`.
- Añadido `engines.node >= 18`.
- Nuevas pruebas de regresión en `tests/unit/hardening.test.js` (35 pruebas en total).

### Pendiente (recomendado)
- `rust/media-proxy`: el cliente HTTP sigue redirecciones hasta 5 saltos sin validar cada destino. Aplicar una `redirect::Policy::custom` que llame a `validate_public_url`.
- Limitar por IP el `/image-proxy` público (hoy no tiene rate limit).
- Añadir `integrity` (SRI) al script de hls.js en `public/index.html`.
- Quitar la API key por defecto `dev-anime1v-key` del frontend público.
- Limpieza periódica de la carpeta `downloads/`.
- Revisar `--no-sandbox` de Chromium y dejarlo solo para entornos de contenedor.
