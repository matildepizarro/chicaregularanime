# Changelog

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
