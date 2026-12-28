(() => {
  "use strict";

  const config = window.CHICA_CONFIG || {};
  const API_BASE = String(config.API_BASE_URL || "").replace(/\/+$/, "");
  const REFRESH_MS = Math.max(2, Number(config.AUTO_REFRESH_MINUTES) || 10) * 60 * 1000;
  const PROVIDER = config.CATALOG_PROVIDER || "animeav1";
  const FAVORITES_KEY = "chicaRegularAnime:favorites:v1";
  const RESOLVE_TIMES_KEY = "chicaRegularAnime:resolveTimes:v1";

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const state = {
    catalog: [], page: 1, genre: "", hasMore: false, loadingMore: false,
    mode: "catalog", query: "", anime: null, episode: null, servers: [],
    hls: null, favorites: loadFavorites(), activeView: "home", lastSync: null,
    autoTimer: null, searchToken: 0,
    filters: { letter: "", type: "", year: "", status: "", sort: "default" },
    heroPicks: [], heroIndex: 0, heroTimer: null, heroInfo: {}, heroLoading: null, serverToken: 0, loadTimer: null
  };

  const elements = {
    hero: $("#hero-feature"), featured: $("#featured-row"), grid: $("#results-grid"),
    favorites: $("#favorites-grid"), title: $("#catalog-count"), loadMore: $("#load-more"),
    end: $("#end-of-catalog"), sync: $("#sync-label"), syncDot: $("#sync-dot"),
    detail: $("#detail-view"), player: $("#player-view"), main: $("main"),
    video: $("#main-player"), placeholder: $("#video-placeholder"), toast: $("#toast")
  };

  function loadFavorites() {
    try { return JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]"); }
    catch { return []; }
  }

  function saveFavorites() {
    try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(state.favorites)); }
    catch { showToast("No pudimos guardar tu lista en este navegador."); }
    updateFavoriteCount();
    renderFavorites();
  }

  function updateFavoriteCount() { $("#favorite-count").textContent = String(state.favorites.length); }

  function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function imageURL(url) {
    if (!url) return "";
    if (!API_BASE) return url;
    return `${API_BASE}/api/v1/anime/image-proxy?url=${encodeURIComponent(url)}`;
  }

  async function apiGet(path, options = {}) {
    if (!API_BASE || API_BASE.includes("TU-SERVICIO")) {
      throw new Error("Falta configurar la URL de tu API en docs/config.js.");
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeout || 25000);
    try {
      const response = await fetch(`${API_BASE}/api/v1/anime/${path}`, {
        method: "GET", headers: { Accept: "application/json" },
        signal: controller.signal, cache: "no-store"
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.success === false) {
        throw new Error(payload.message || `La API respondió ${response.status}.`);
      }
      return payload;
    } finally { clearTimeout(timeout); }
  }

  function setSyncStatus(status, label) {
    elements.sync.textContent = label;
    elements.syncDot.classList.toggle("is-error", status === "error");
    elements.syncDot.classList.toggle("is-loading", status === "loading");
  }

  function formatSyncDate(date) {
    return new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit" }).format(date);
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("show");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => elements.toast.classList.remove("show"), 2800);
  }

  function showMainView(view = "home") {
    state.activeView = view;
    elements.detail.hidden = true;
    elements.player.hidden = true;
    elements.main.hidden = false;
    stopVideo();
    $$(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.nav === view));
  }

  function openDetailView() {
    state.activeView = "detail";
    elements.main.hidden = true;
    elements.player.hidden = true;
    elements.detail.hidden = false;
    stopVideo();
    window.scrollTo({ top: 0, behavior: "smooth" });
    $$(".nav-link").forEach((link) => link.classList.remove("active"));
  }

  function openPlayerView() {
    state.activeView = "player";
    elements.main.hidden = true;
    elements.detail.hidden = true;
    elements.player.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
    $$(".nav-link").forEach((link) => link.classList.remove("active"));
  }

  function getAnimeId(anime) { return anime.url || anime.slug || anime.title; }

  function isFavorite(anime) {
    const id = getAnimeId(anime);
    return state.favorites.some((item) => getAnimeId(item) === id);
  }

  function toggleFavorite(anime) {
    const id = getAnimeId(anime);
    if (isFavorite(anime)) {
      state.favorites = state.favorites.filter((item) => getAnimeId(item) !== id);
      showToast("Quitado de tu lista ♡");
    } else {
      state.favorites.unshift({
        id: anime.id || null, title: anime.title, url: anime.url,
        image: anime.image || "", type: anime.type || "Anime", year: anime.year || ""
      });
      showToast("Guardado en tu lista, yay! 💗");
    }
    saveFavorites();
    renderCatalogCards();
    renderFeatured();
  }

  function cardTemplate(anime, index = 0) {
    const title = escapeHTML(anime.title || "Anime sin título");
    const img = imageURL(anime.image || anime.poster || "");
    const favorite = isFavorite(anime);
    const label = anime.type || "Anime";
    return `
      <article class="anime-card" data-anime-index="${index}" tabindex="0" role="button" aria-label="Ver detalles de ${title}">
        <div class="card-poster">
          ${img ? `<img src="${escapeHTML(img)}" alt="Portada de ${title}" loading="lazy" referrerpolicy="no-referrer">` : `<div class="poster-fallback">૮₍ ˶ᵔ ᵕ ᵔ˶ ₎ა</div>`}
          <span class="poster-type">${escapeHTML(label)}</span>
          <button class="favorite-button ${favorite ? "saved" : ""}" data-favorite-index="${index}" aria-label="${favorite ? "Quitar de" : "Añadir a"} mi lista">${favorite ? "♥" : "♡"}</button>
          <div class="poster-hover"><span>Ver detalles</span></div>
        </div>
        <div class="card-info"><h3>${title}</h3><div class="card-meta"><span>${escapeHTML(label)}</span><span>${escapeHTML(anime.year || "")}</span></div></div>
      </article>`;
  }

  function bindCardEvents(container, sourceArray) {
    container.querySelectorAll("[data-anime-index]").forEach((card) => {
      const index = Number(card.dataset.animeIndex);
      const open = () => loadAnimeDetail(sourceArray[index]);
      card.addEventListener("click", (event) => {
        const favoriteButton = event.target.closest("[data-favorite-index]");
        if (favoriteButton) {
          event.stopPropagation();
          toggleFavorite(sourceArray[Number(favoriteButton.dataset.favoriteIndex)]);
        } else open();
      });
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
      });
    });
  }

  function renderCatalogCards() {
    const source = state.mode === "search" ? state.searchResults || [] : applyClientFilters(state.catalog);
    if (state.mode !== "search") refreshFilterOptions();
    if (!source.length) {
      elements.grid.innerHTML = `<div class="empty-state"><span>૮₍ ˶•⤙•˶ ₎ა</span><b>No encontramos anime con esos filtros.</b><small>Prueba con otra letra, año o estado, o limpia los filtros.</small></div>`;
      return;
    }
    elements.grid.innerHTML = source.map((anime, index) => cardTemplate(anime, index)).join("");
    bindCardEvents(elements.grid, source);
  }

  function renderFeatured() {
    const picks = state.catalog.slice(0, 6);
    state.heroPicks = picks;
    if (state.heroIndex >= picks.length) state.heroIndex = 0;
    renderHeroDots();
    showHero(state.heroIndex);
    if (picks.length > 1) startHeroTimer();

    elements.featured.innerHTML = picks.slice(0, 4).map((anime, index) => {
      const img = imageURL(anime.image || "");
      return `<button class="mini-feature" data-feature-index="${index}"><span class="mini-feature-image">${img ? `<img src="${escapeHTML(img)}" alt="" loading="lazy">` : "♡"}</span><span class="mini-feature-copy"><b>${escapeHTML(anime.title)}</b><small>${escapeHTML(anime.type || "Anime")} ${anime.year ? `· ${escapeHTML(anime.year)}` : ""}</small></span><span class="mini-arrow">↗</span></button>`;
    }).join("");
    elements.featured.querySelectorAll("[data-feature-index]").forEach((button) => button.addEventListener("click", () => loadAnimeDetail(picks[Number(button.dataset.featureIndex)])));
  }

  // --- Hero (carrusel de destacados) ---
  function renderHeroDots() {
    const dots = $("#hero-dots");
    const picks = state.heroPicks || [];
    dots.innerHTML = picks.length > 1
      ? picks.map((_, i) => `<button class="hero-dot" data-hero-dot="${i}" aria-label="Destacado ${i + 1}"></button>`).join("")
      : "";
    dots.querySelectorAll("[data-hero-dot]").forEach((dot) => dot.addEventListener("click", () => {
      showHero(Number(dot.dataset.heroDot));
      startHeroTimer();
    }));
  }

  function showHero(index) {
    const picks = state.heroPicks || [];
    if (!picks.length) return;
    state.heroIndex = (index + picks.length) % picks.length;
    const lead = picks[state.heroIndex];
    const bg = imageURL(lead.backdrop || lead.image || "");
    const info = state.heroInfo[lead.url];
    const description = info?.description || "Abre el anime para leer la sinopsis y elegir tu episodio.";
    const genres = (info?.genres || []).slice(0, 4).map((genre) => `<span>${escapeHTML(genre.name || genre)}</span>`).join("");

    elements.hero.innerHTML = `
      <div class="hero-image" ${bg ? `style="background-image:url('${escapeHTML(bg)}')"` : ""}></div>
      <div class="hero-shade" aria-hidden="true"></div>
      <div class="hero-card-content">
        <span class="feature-label">♡ DESTACADO</span>
        <h2>${escapeHTML(lead.title)}</h2>
        <div class="hero-meta">
          <span>${escapeHTML(lead.type || "Anime")}</span>
          ${lead.year ? `<span>${escapeHTML(lead.year)}</span>` : ""}
          ${lead.status ? `<span class="status-pill">${escapeHTML(lead.status)}</span>` : ""}
        </div>
        ${genres ? `<div class="hero-genres">${genres}</div>` : ""}
        <p class="hero-description">${escapeHTML(description)}</p>
        <button class="button button-primary feature-open">▶ Ver anime</button>
      </div>`;
    elements.hero.querySelector(".feature-open").addEventListener("click", () => loadAnimeDetail(lead));
    $$("[data-hero-dot]").forEach((dot, i) => dot.classList.toggle("active", i === state.heroIndex));
    if (!info) loadHeroInfo(lead);
  }

  async function loadHeroInfo(anime) {
    if (!anime?.url || state.heroInfo[anime.url] !== undefined || state.heroLoading === anime.url) return;
    state.heroLoading = anime.url;
    try {
      const response = await apiGet(`info?url=${encodeURIComponent(anime.url)}`, { timeout: 20000 });
      state.heroInfo[anime.url] = response.data || {};
    } catch (_error) {
      state.heroInfo[anime.url] = {};
    } finally {
      state.heroLoading = null;
    }
    if (state.heroPicks[state.heroIndex]?.url === anime.url) showHero(state.heroIndex);
  }

  function startHeroTimer() {
    clearInterval(state.heroTimer);
    state.heroTimer = setInterval(() => {
      if (!document.hidden && state.heroPicks.length > 1 && state.activeView === "home") showHero(state.heroIndex + 1);
    }, 7000);
  }

  // --- Filtros del catálogo ---
  function normalizeLetter(title = "") {
    const first = String(title).trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").charAt(0).toUpperCase();
    return /[A-Z]/.test(first) ? first : "#";
  }

  function applyClientFilters(list) {
    const f = state.filters;
    const filtered = list.filter((anime) => {
      if (f.type && (anime.type || "") !== f.type) return false;
      if (f.year && String(anime.year || "") !== f.year) return false;
      if (f.status && (anime.status || "") !== f.status) return false;
      if (f.letter && normalizeLetter(anime.title) !== f.letter) return false;
      return true;
    });
    const byTitle = (a, b) => String(a.title || "").localeCompare(String(b.title || ""), "es", { sensitivity: "base" });
    const byYear = (a, b) => Number(a.year || 0) - Number(b.year || 0);
    if (f.sort === "title-asc") return [...filtered].sort(byTitle);
    if (f.sort === "title-desc") return [...filtered].sort((a, b) => byTitle(b, a));
    if (f.sort === "year-desc") return [...filtered].sort((a, b) => byYear(b, a));
    if (f.sort === "year-asc") return [...filtered].sort(byYear);
    return filtered;
  }

  function fillSelect(select, values, placeholder) {
    const current = select.value;
    select.innerHTML = `<option value="">${placeholder}</option>` + values.map((value) => `<option value="${escapeHTML(value)}">${escapeHTML(value)}</option>`).join("");
    select.value = values.includes(current) ? current : "";
  }

  function refreshFilterOptions() {
    const unique = (key) => [...new Set(state.catalog.map((anime) => String(anime[key] || "")).filter(Boolean))];
    fillSelect($("#type-filter"), unique("type").sort(), "Seleccionar");
    fillSelect($("#year-filter"), unique("year").sort((a, b) => Number(b) - Number(a)), "Seleccionar");
    fillSelect($("#status-filter"), unique("status").sort(), "Seleccionar");
  }

  function updateCatalogCount() {
    if (state.mode === "search") return;
    const visible = applyClientFilters(state.catalog).length;
    const filtering = visible !== state.catalog.length;
    elements.title.textContent = filtering
      ? `${visible} de ${state.catalog.length} títulos cargados`
      : `${state.catalog.length} títulos encontrados`;
  }

  function buildLetterBar() {
    const letters = ["#", ...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))];
    $("#letter-bar").innerHTML = letters.map((letter) => `<button class="letter-button" data-letter="${letter}" type="button">${letter}</button>`).join("");
    $("#letter-bar").querySelectorAll("[data-letter]").forEach((button) => button.addEventListener("click", () => {
      const letter = button.dataset.letter;
      state.filters.letter = state.filters.letter === letter ? "" : letter;
      syncLetterBar();
      renderCatalogCards();
      updateCatalogCount();
    }));
  }

  function syncLetterBar() {
    $$("[data-letter]").forEach((button) => button.classList.toggle("active", button.dataset.letter === state.filters.letter));
  }

  function applyFilters() {
    const genre = $("#genre-select").value;
    state.filters.type = $("#type-filter").value;
    state.filters.year = $("#year-filter").value;
    state.filters.status = $("#status-filter").value;
    const genreChanged = genre !== state.genre;
    state.genre = genre;
    state.mode = "catalog";
    state.query = "";
    $("#search-input").value = "";
    showMainView("catalog");
    if (genreChanged || !state.catalog.length) loadCatalog({ reset: true });
    else { renderCatalogCards(); updateCatalogCount(); }
    document.querySelector("#catalogo").scrollIntoView({ behavior: "smooth" });
  }

  function clearFilters() {
    state.filters = { letter: "", type: "", year: "", status: "", sort: "default" };
    ["#type-filter", "#year-filter", "#status-filter"].forEach((id) => { $(id).value = ""; });
    $("#sort-filter").value = "default";
    syncLetterBar();
    const hadGenre = state.genre !== "";
    $("#genre-select").value = "";
    // Si venía de una búsqueda o de un género, vuelve al catálogo completo
    if (hadGenre || state.mode === "search") applyFilters();
    else { renderCatalogCards(); updateCatalogCount(); }
  }

  function renderFavorites() {
    if (!state.favorites.length) {
      elements.favorites.innerHTML = `<div class="empty-state"><span>♡</span><b>Tu lista está esperando amorcito.</b><small>Presiona el corazoncito de una tarjeta para guardarla.</small></div>`;
      return;
    }
    elements.favorites.innerHTML = state.favorites.map((anime, index) => cardTemplate(anime, index)).join("");
    bindCardEvents(elements.favorites, state.favorites);
  }

  async function loadCatalog({ reset = true, silent = false } = {}) {
    if (state.loadingMore) return;
    if (reset) { state.page = 1; state.hasMore = false; }
    if (!silent) setSyncStatus("loading", "Actualizando catálogo...");
    if (!silent && reset) {
      elements.grid.innerHTML = `<div class="empty-state loading-state"><span class="loading-heart">♡</span><b>Buscando anime...</b><small>Estamos ordenando tu estantería.</small></div>`;
    }
    try {
      const page = reset ? 1 : state.page + 1;
      const params = new URLSearchParams({ provider: PROVIDER, page: String(page), nocache: "true" });
      if (state.genre) params.set("genre", state.genre);
      const response = await apiGet(`catalog?${params.toString()}`);
      const results = response.data?.results || [];
      if (reset) state.catalog = results;
      else state.catalog = state.catalog.concat(results);
      state.page = page;
      state.hasMore = Boolean(response.data?.hasMore) && results.length > 0;
      state.mode = "catalog";
      renderCatalogCards();
      if (reset) renderFeatured();
      updateCatalogCount();
      elements.loadMore.hidden = !state.hasMore;
      elements.end.hidden = state.hasMore || state.catalog.length === 0;
      state.lastSync = new Date();
      setSyncStatus("ok", `Sincronizado ${formatSyncDate(state.lastSync)}`);
    } catch (error) {
      console.error("Catálogo:", error);
      if (!state.catalog.length || !silent) {
        elements.grid.innerHTML = `<div class="empty-state error-state"><span>૮₍ ˃̣̣̥⌓˂̣̣̥ ₎ა</span><b>No pudimos conectar con el catálogo.</b><small>${escapeHTML(error.message)} Revisa la URL de la API y que el backend esté activo.</small></div>`;
      }
      setSyncStatus("error", "No se pudo sincronizar");
    }
  }

  async function loadMoreCatalog() {
    if (state.loadingMore || !state.hasMore || state.mode !== "catalog") return;
    state.loadingMore = true;
    elements.loadMore.disabled = true;
    elements.loadMore.textContent = "Cargando... ♡";
    try {
      const nextPage = state.page + 1;
      const params = new URLSearchParams({ provider: PROVIDER, page: String(nextPage) });
      if (state.genre) params.set("genre", state.genre);
      const response = await apiGet(`catalog?${params.toString()}`);
      const results = response.data?.results || [];
      state.catalog = state.catalog.concat(results);
      state.page = nextPage;
      state.hasMore = Boolean(response.data?.hasMore) && results.length > 0;
      renderCatalogCards();
      updateCatalogCount();
      elements.loadMore.hidden = !state.hasMore;
      elements.end.hidden = state.hasMore;
    } catch (error) { showToast(`No pudimos cargar más: ${error.message}`); }
    finally { state.loadingMore = false; elements.loadMore.disabled = false; elements.loadMore.textContent = "Cargar más anime ⤵"; }
  }

  async function performSearch(query) {
    const q = String(query || "").trim();
    if (!q) return;
    const token = ++state.searchToken;
    showMainView("catalog");
    state.mode = "search";
    state.query = q;
    state.genre = "";
    $("#genre-select").value = "";
    elements.title.textContent = `Buscando “${q}”...`;
    elements.grid.innerHTML = `<div class="empty-state loading-state"><span class="loading-heart">♡</span><b>Buscando ${escapeHTML(q)}...</b></div>`;
    elements.loadMore.hidden = true;
    elements.end.hidden = true;
    try {
      const response = await apiGet(`search?q=${encodeURIComponent(q)}&domain=animeav1.com`);
      if (token !== state.searchToken) return;
      state.searchResults = response.data?.results || [];
      renderCatalogCards();
      elements.title.textContent = `${state.searchResults.length} resultados para “${q}”`;
    } catch (error) {
      elements.grid.innerHTML = `<div class="empty-state error-state"><span>♡</span><b>La búsqueda no pudo completarse.</b><small>${escapeHTML(error.message)}</small></div>`;
    }
  }

  async function loadAnimeDetail(anime) {
    if (!anime?.url) { showToast("No encontramos el enlace de este anime."); return; }
    state.selectedListing = anime;
    openDetailView();
    $("#detail-title").textContent = "Cargando detalles...";
    $("#detail-description").textContent = "Buscando sinopsis y episodios.";
    $("#detail-poster").innerHTML = `<span class="poster-loader">♡</span>`;
    $("#detail-genres").innerHTML = "";
    $("#episodes-grid").innerHTML = `<div class="empty-state loading-state"><span class="loading-heart">♡</span><b>Cargando episodios...</b></div>`;
    try {
      const response = await apiGet(`info?url=${encodeURIComponent(anime.url)}`);
      state.anime = response.data;
      renderAnimeDetail(response.data);
    } catch (error) {
      $("#detail-title").textContent = "No pudimos abrir este anime";
      $("#detail-description").textContent = error.message;
      $("#episodes-grid").innerHTML = `<div class="empty-state">Intenta de nuevo más tarde. ♡</div>`;
    }
  }

  function renderAnimeDetail(anime) {
    const selected = state.selectedListing || anime;
    $("#detail-title").textContent = anime.title || selected.title || "Anime";
    $("#detail-description").textContent = anime.description || "No hay sinopsis disponible.";
    $("#detail-type").textContent = anime.type || "Anime";
    $("#detail-year").textContent = anime.year || "";
    const poster = imageURL(anime.image || selected.image || "");
    $("#detail-poster").innerHTML = poster ? `<img src="${escapeHTML(poster)}" alt="Portada de ${escapeHTML(anime.title)}">` : `<span>♡</span>`;
    $("#detail-genres").innerHTML = (anime.genres || []).map((genre) => `<span>${escapeHTML(genre.name || genre)}</span>`).join("");
    $("#detail-facts").innerHTML = [anime.status, anime.totalEpisodes ? `${anime.totalEpisodes} episodios` : "", anime.score ? `★ ${anime.score}` : ""].filter(Boolean).map((fact) => `<span>${escapeHTML(fact)}</span>`).join("");
    const favoriteObject = { ...selected, ...anime, url: selected.url || anime.url, image: anime.image || selected.image };
    const favoriteButton = $("#detail-favorite");
    favoriteButton.textContent = isFavorite(favoriteObject) ? "♥ En mi lista" : "♡ Añadir a mi lista";
    favoriteButton.onclick = () => { toggleFavorite(favoriteObject); favoriteButton.textContent = isFavorite(favoriteObject) ? "♥ En mi lista" : "♡ Añadir a mi lista"; };

    const episodes = [...(anime.episodes || [])].sort((a, b) => Number(a.number) - Number(b.number));
    $("#episode-total").textContent = `${episodes.length} capítulos`;
    const grid = $("#episodes-grid");
    if (!episodes.length) { grid.innerHTML = `<div class="empty-state">Todavía no hay episodios disponibles. ♡</div>`; return; }
    grid.innerHTML = episodes.map((episode) => `<button class="episode-button" data-episode-url="${escapeHTML(episode.url)}" data-episode-number="${escapeHTML(episode.number)}"><span>▶</span><b>Episodio ${escapeHTML(episode.number)}</b><small>Ver capítulo ♡</small></button>`).join("");
    grid.querySelectorAll("[data-episode-url]").forEach((button) => button.addEventListener("click", () => playEpisode(button.dataset.episodeUrl, button.dataset.episodeNumber)));
  }

  async function playEpisode(url, number) {
    if (!state.anime) return;
    state.episode = { url, number };
    openPlayerView();
    $("#player-title").textContent = state.anime.title || "Anime";
    $("#player-subtitle").textContent = `Buscando servidores para el episodio ${number}...`;
    $("#server-list").innerHTML = `<div class="server-loading">Consultando servidores... ♡</div>`;
    $("#external-link").hidden = true;
    showVideoPlaceholder("Buscando servidores de tu episodio...", "Un momento, ya casi.");
    try {
      const response = await apiGet(`episode?url=${encodeURIComponent(url)}`);
      state.servers = response.data?.servers?.sub || response.data?.streamLinks?.SUB || [];
      state.dubServers = response.data?.servers?.dub || response.data?.streamLinks?.DUB || [];
      renderServers(state.servers, state.dubServers);
      if (state.servers.length) selectServer(state.servers[0]);
      else if (state.dubServers.length) selectServer(state.dubServers[0]);
      else {
        $("#player-subtitle").textContent = "No encontramos servidores disponibles.";
        $("#server-list").innerHTML = `<p class="server-empty">No hay servidores para este capítulo. Prueba más tarde.</p>`;
      }
    } catch (error) {
      $("#player-subtitle").textContent = "No pudimos cargar los servidores.";
      $("#server-list").innerHTML = `<p class="server-empty">${escapeHTML(error.message)}</p>`;
    }
  }

  function renderServers(sub, dub) {
    const list = $("#server-list");
    const groups = [{ name: "SUB", items: sub }, { name: "DUB", items: dub }].filter((group) => group.items?.length);
    list.innerHTML = groups.map((group) => `<div class="server-group"><div class="server-group-title">${group.name === "SUB" ? "Subtitulado" : "Doblado"} <span>${group.items.length}</span></div>${group.items.map((server, index) => `<button class="server-button" data-server-kind="${group.name}" data-server-index="${index}"><span class="server-heart">♡</span><b>${escapeHTML(server.server || `Servidor ${index + 1}`)}</b><small>Conectar ↗</small></button>`).join("")}</div>`).join("");
    list.querySelectorAll("[data-server-kind]").forEach((button) => {
      button.addEventListener("click", () => {
        const pool = button.dataset.serverKind === "SUB" ? sub : dub;
        list.querySelectorAll(".server-button").forEach((item) => item.classList.remove("active"));
        button.classList.add("active");
        selectServer(pool[Number(button.dataset.serverIndex)]);
      });
    });
  }

  async function selectServer(server) {
    if (!server?.url) return;
    stopVideo();

    const external = $("#external-link");
    external.href = server.url;
    external.hidden = false;
    external.textContent = `♡ Abrir ${server.server || "servidor"} en otra pestaña`;
    external.classList.remove("external-link-primary");

    let host = "";
    try { host = new URL(server.url).hostname.toLowerCase(); } catch (_) {}


    const name = `${server.server || ""} ${server.url}`.toLowerCase();
    // El backend tiene resolutores para varios de estos hosts (incluido UPNShare).
    const supportsResolve = /voe|wish|tape|playnix|medix|vidhide|dood|byse|yourupload|mp4upload|uns\.bio|upnshare|pixeldrain|1fichier|filemoon|mixdrop|hqq|netu/.test(name);
    const token = state.serverToken;

    if (!supportsResolve) {
      showProviderEmbed(server, external);
      return;
    }

    // Mostramos un contador desde el inicio; el usuario ve cuánto lleva y cuánto falta.
    const startedAt = Date.now();
    startLoadingCountdown(server.server || "Servidor", host);
    const outcome = await apiGet(`resolve?url=${encodeURIComponent(server.url)}`, { timeout: 60000 })
      .then((data) => ({ data }), (error) => ({ error }));
    if (token !== state.serverToken) return;
    stopLoadingCountdown();

    if (outcome.data) {
      recordResolveTime(host, (Date.now() - startedAt) / 1000);
      if (playResolved(outcome.data, server)) return;
    } else {
      console.info("No se pudo resolver el stream directo; se usa el reproductor del proveedor.", outcome.error);
    }
    showProviderEmbed(server, external);
  }

  // --- Contador de carga del capítulo ---
  function loadResolveTimes() {
    try { return JSON.parse(localStorage.getItem(RESOLVE_TIMES_KEY) || "{}"); }
    catch { return {}; }
  }

  // Guarda cuánto tardó cada servidor (últimas 5 veces) para estimar la próxima espera
  function recordResolveTime(host, seconds) {
    if (!host || !Number.isFinite(seconds)) return;
    const times = loadResolveTimes();
    times[host] = [...(times[host] || []), Math.round(seconds)].slice(-5);
    try { localStorage.setItem(RESOLVE_TIMES_KEY, JSON.stringify(times)); } catch (_) {}
  }

  function estimateResolveTime(host) {
    const samples = loadResolveTimes()[host];
    if (!samples?.length) return null;
    return Math.max(1, Math.round(samples.reduce((sum, value) => sum + value, 0) / samples.length));
  }

  function startLoadingCountdown(serverName, host) {
    const startedAt = Date.now();
    const estimate = estimateResolveTime(host);
    const render = () => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      const progress = Math.min(95, (elapsed / (estimate || 45)) * 100);
      let timing;
      if (estimate) {
        const remaining = estimate - elapsed;
        timing = remaining > 0 ? `faltan unos ${remaining} s` : "ya casi…";
      } else {
        timing = "primera vez con este servidor, puede tardar entre 20 y 60 s";
      }
      elements.placeholder.innerHTML = `
        <span>▶</span>
        <b>Cargando el capítulo…</b>
        <div class="load-progress" aria-hidden="true"><i style="width:${progress.toFixed(1)}%"></i></div>
        <small><b>${elapsed} s</b> transcurridos · ${escapeHTML(timing)}</small>
        <small class="load-hint">${escapeHTML(serverName)} · Buscando el enlace directo</small>`;
      elements.placeholder.hidden = false;
      elements.video.hidden = true;
    };
    render();
    clearInterval(state.loadTimer);
    state.loadTimer = setInterval(render, 1000);
  }

  function stopLoadingCountdown() {
    clearInterval(state.loadTimer);
    state.loadTimer = null;
  }

  // Reproduce el stream directo si el backend lo entregó. Devuelve true si lo hizo.
  function playResolved(data, server) {
    if (!data?.streamUrl || data.streamUrl === server.url) return false;
    const playback = data.proxyStreamUrl || data.streamUrl;
    stopVideo();
    startVideo(playback, data.mediaType || (/\.m3u8/i.test(playback) ? "hls" : "mp4"));
    $("#player-subtitle").textContent = `Episodio ${state.episode.number} · ${data.server || server.server} ♡`;
    return true;
  }

  // Muestra el reproductor del proveedor en un iframe. El botón externo queda disponible como alternativa.
  function showProviderEmbed(server, external) {
    $("#player-subtitle").textContent = `Episodio ${state.episode.number} · ${server.server || "Servidor externo"}`;
    loadIframe(server.url);
  }

  function showVideoPlaceholder(title, subtitle) {
    elements.placeholder.innerHTML = `<span>▶</span><b>${escapeHTML(title)}</b><small>${escapeHTML(subtitle)}</small>`;
    elements.placeholder.hidden = false;
    elements.video.hidden = true;
  }

  function startVideo(url, type) {
    elements.placeholder.hidden = true;
    elements.video.hidden = false;
    elements.video.controls = true;
    elements.video.onerror = () => {
      $("#external-link").classList.add("external-link-primary");
      showVideoPlaceholder("No se pudo reproducir dentro de la página.", "Prueba abrir el servidor directamente con el botón rosa.");
    };

    if (type === "hls" && window.Hls && Hls.isSupported()) {
      state.hls = new Hls({ maxBufferLength: 30, enableWorker: true });
      state.hls.loadSource(url);
      state.hls.attachMedia(elements.video);
      state.hls.on(Hls.Events.MANIFEST_PARSED, () => elements.video.play().catch(() => {}));
      state.hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          $("#external-link").classList.add("external-link-primary");
          showVideoPlaceholder("Este HLS no pudo reproducirse aquí.", "Abre el servidor directamente con el botón rosa.");
        }
      });
      return;
    }

    if (type === "hls" && !elements.video.canPlayType("application/vnd.apple.mpegurl")) {
      elements.video.hidden = true;
      $("#external-link").classList.add("external-link-primary");
      showVideoPlaceholder("Tu navegador no puede reproducir este HLS directamente.", "Abre el servidor en otra pestaña para verlo.");
      return;
    }

    elements.video.src = url;
    elements.video.load();
    elements.video.play().catch(() => {});
  }

  function loadIframe(url) {
    const frame = $("#video-frame");
    elements.video.hidden = true;
    elements.placeholder.hidden = true;
    let iframe = $("#external-player-frame");
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.id = "external-player-frame";
      iframe.title = "Reproductor externo del episodio";
      iframe.allow = "autoplay; picture-in-picture; fullscreen";
      iframe.allowFullscreen = true;
      // Sandbox: el reproductor puede reproducir video, pero no abrir pestañas ni redirigir la página.
      // Así se bloquean los anuncios que aparecen al hacer clic en el video.
      iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-presentation");
      iframe.referrerPolicy = "no-referrer-when-downgrade";
      frame.appendChild(iframe);
    }
    iframe.src = url;
  }

  function stopVideo() {
    // Invalida las resoluciones pendientes: ya no deben cambiar el reproductor
    state.serverToken += 1;
    stopLoadingCountdown();
    if (state.hls) { state.hls.destroy(); state.hls = null; }
    if (elements.video) { elements.video.pause(); elements.video.removeAttribute("src"); elements.video.load(); }
    const iframe = $("#external-player-frame");
    if (iframe) { iframe.src = "about:blank"; iframe.remove(); }
    if (elements.placeholder) elements.placeholder.hidden = false;
  }

  function openRandomAnime() {
    const choices = state.catalog.filter((item) => item.url);
    if (choices.length) loadAnimeDetail(choices[Math.floor(Math.random() * choices.length)]);
    else showToast("Primero necesitamos cargar el catálogo ♡");
  }

  function startAutoRefresh() {
    clearInterval(state.autoTimer);
    state.autoTimer = setInterval(() => {
      if (document.visibilityState === "visible" && state.mode === "catalog" &&
          (state.activeView === "home" || state.activeView === "catalog")) {
        loadCatalog({ reset: true, silent: true });
      }
    }, REFRESH_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && state.mode === "catalog" &&
          (state.activeView === "home" || state.activeView === "catalog") && state.lastSync &&
          Date.now() - state.lastSync.getTime() > REFRESH_MS) {
        loadCatalog({ reset: true, silent: true });
      }
    });
  }

  function setupEvents() {
    $(".brand").addEventListener("click", (event) => {
      event.preventDefault();
      showMainView("home");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    $("#search-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const query = $("#search-input").value;
      showMainView("catalog");
      performSearch(query);
      document.querySelector("#catalogo").scrollIntoView({ behavior: "smooth" });
    });
    $("#apply-filters").addEventListener("click", applyFilters);
    $("#clear-filters").addEventListener("click", clearFilters);
    ["#type-filter", "#year-filter", "#status-filter", "#sort-filter"].forEach((id) => {
      $(id).addEventListener("change", () => {
        state.filters.type = $("#type-filter").value;
        state.filters.year = $("#year-filter").value;
        state.filters.status = $("#status-filter").value;
        state.filters.sort = $("#sort-filter").value;
        renderCatalogCards();
        updateCatalogCount();
      });
    });
    $("#hero-prev").addEventListener("click", () => { showHero(state.heroIndex - 1); startHeroTimer(); });
    $("#hero-next").addEventListener("click", () => { showHero(state.heroIndex + 1); startHeroTimer(); });
    $("#load-more").addEventListener("click", loadMoreCatalog);
    $("#refresh-button").addEventListener("click", () => loadCatalog({ reset: true }));
    $("#hero-random").addEventListener("click", openRandomAnime);
    $("#detail-back").addEventListener("click", () => { showMainView("catalog"); document.querySelector("#catalogo").scrollIntoView({ behavior: "smooth" }); });
    $("#player-back").addEventListener("click", () => { showMainView("detail"); openDetailView(); });
    $$(".nav-link").forEach((link) => link.addEventListener("click", (event) => {
      event.preventDefault();
      const view = link.dataset.nav;
      $(".main-nav").classList.remove("mobile-open");
      $("#mobile-menu").setAttribute("aria-expanded", "false");
      showMainView(view === "home" ? "home" : view === "list" ? "list" : "catalog");
      if (view === "list") document.querySelector("#mi-lista").scrollIntoView({ behavior: "smooth" });
      else if (view === "catalog") document.querySelector("#catalogo").scrollIntoView({ behavior: "smooth" });
      else window.scrollTo({ top: 0, behavior: "smooth" });
      if (view === "list") renderFavorites();
    }));
    $("#mobile-menu").addEventListener("click", () => {
      const nav = $(".main-nav");
      const open = nav.classList.toggle("mobile-open");
      $("#mobile-menu").setAttribute("aria-expanded", String(open));
    });
    $$(".footer-links a").forEach((link) => link.addEventListener("click", (event) => {
      const hash = link.getAttribute("href");
      if (hash === "#inicio") { showMainView("home"); window.scrollTo({ top: 0, behavior: "smooth" }); }
      else if (hash === "#catalogo") { showMainView("catalog"); document.querySelector("#catalogo").scrollIntoView({ behavior: "smooth" }); }
      else { showMainView("list"); document.querySelector("#mi-lista").scrollIntoView({ behavior: "smooth" }); renderFavorites(); }
    }));
  }

  function init() {
    setupEvents();
    buildLetterBar();
    updateFavoriteCount();
    renderFavorites();
    if (!API_BASE || API_BASE.includes("TU-SERVICIO")) {
      setSyncStatus("error", "Falta configurar la API");
      elements.grid.innerHTML = `<div class="empty-state error-state"><span>🎀</span><b>¡Tu web ya está lista!</b><small>Falta conectar el backend. Edita <code>docs/config.js</code> y reemplaza la URL de ejemplo por la URL pública de tu API.</small></div>`;
      return;
    }
    loadCatalog({ reset: true });
    startAutoRefresh();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
