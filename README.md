# Chica Regular Anime ♡

Sitio de anime en español con estética rosa/kawaii, inspirado en la estructura de la página HTML que compartiste. Está preparado para publicarse desde GitHub Pages y usa el backend Anime1v API del ZIP que adjuntaste.

## Qué incluye

- Portada destacada que se alimenta del catálogo de AnimeAV1.
- Catálogo paginado, carga de más, filtros por género y búsqueda.
- Ficha individual con sinopsis, géneros y lista de episodios.
- Reproductor HTML5/HLS cuando el proveedor entrega un enlace compatible, con alternativa de iframe y enlace externo.
- Lista de favoritos guardada localmente en el navegador.
- Sincronización automática del catálogo al abrir y cada 10 minutos (configurable en `docs/config.js`). También hay un botón de actualización manual.
- Diseño adaptable a celular, tablet y computador.

## Importante sobre la actualización automática

La API incluida ofrece `/catalog`, `/search`, `/info`, `/episode` y `/resolve`. El sitio refresca el catálogo consultando `/catalog` directamente a la fuente. La API adjunta no incluye una ruta específica con el historial de últimos episodios actualizados ni una API de comentarios en vivo, así que el sitio no inventa esos datos. La API aplica además una caché interna configurable.

## Publicación

El proyecto tiene dos partes: GitHub Pages (la web estática) y un backend Node.js (la API). GitHub Pages no puede ejecutar Node.js ni mantener una API Key privada en JavaScript público; por eso el backend se configura con un modo de consulta pública de solo lectura, limitado por IP.

### 1. Sube el proyecto a GitHub

1. Crea un repositorio nuevo en GitHub, por ejemplo `chica-regular-anime`.
2. Sube todos los archivos y carpetas de este proyecto a la raíz del repositorio.
3. Mantén el archivo `render.yaml` y el `Dockerfile` en la raíz: Render los usa para desplegar el backend.

### 2. Despliega el backend

1. En Render, crea un despliegue tipo **Blueprint** y conecta el repositorio.
2. Render detectará `render.yaml` y desplegará el servicio `chica-regular-anime-api`.
3. Espera a que el servicio tenga una URL pública, por ejemplo `https://chica-regular-anime-api.onrender.com`.
4. Abre `https://TU-API.onrender.com/health` y comprueba que responda con `"status":"ok"`.

El `render.yaml` deja `PUBLIC_READ_API=true`. Esto permite sin API Key solo estas consultas GET: proveedores, búsqueda, ficha, episodios, catálogo y resolución. Las operaciones POST de descargas siguen requiriendo autenticación. Las consultas públicas quedan sujetas al límite diario por IP configurado en Render.

### 3. Conecta la web con tu API

Edita `docs/config.js` y reemplaza:

```js
API_BASE_URL: "https://TU-SERVICIO.onrender.com",
```

por la URL exacta que te entregó Render, sin una barra final. Ejemplo:

```js
API_BASE_URL: "https://chica-regular-anime-api.onrender.com",
```

Guarda y sube el cambio a GitHub.

### 4. Activa GitHub Pages

1. En GitHub abre el repositorio y entra a **Settings → Pages**.
2. En **Build and deployment**, selecciona **Deploy from a branch**.
3. Elige la rama `main` y la carpeta `/docs`.
4. Guarda. GitHub te mostrará la dirección pública del sitio.

Cada vez que subas cambios a `/docs`, GitHub Pages actualizará la web. Los títulos del catálogo se actualizan desde la API cada 10 minutos sin tener que volver a publicar el sitio.

## Ajustes rápidos

En `docs/config.js`:

- `API_BASE_URL`: URL pública del backend.
- `AUTO_REFRESH_MINUTES`: intervalo de actualización del catálogo (por defecto, 10 minutos; mínimo práctico 2).
- `CATALOG_PROVIDER`: proveedor usado para catálogo (`animeav1`).

## Archivos principales

- `docs/index.html`: estructura de la web.
- `docs/styles.css`: diseño rosa/kawaii y responsive.
- `docs/app.js`: catálogo, búsqueda, fichas, episodios, reproductor y favoritos.
- `docs/config.js`: URL de la API e intervalo de actualización.
- `src/`: backend Node.js del ZIP que compartiste, con el acceso GET público de solo lectura añadido.

## Notas

- Los enlaces de streaming dependen de AnimeAV1 y de cada servidor externo: pueden cambiar, expirar, bloquear iframes o no permitir reproducción directa.
- Los pósteres se sirven a través del endpoint de proxy de imágenes de la API.
- La lista de favoritos se guarda en `localStorage`; no se sincroniza entre dispositivos.
- Revisa las condiciones y derechos de uso de las fuentes y contenidos que decidas enlazar.
