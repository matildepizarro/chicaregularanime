const express = require("express");
const axios = require("axios");
const { pipeline } = require("node:stream");
const { assertSafePublicUrlAsync } = require("../utils/security");
const { ApiError } = require("../utils/api-error");
const { isValidSignature, rewritePlaylist } = require("../utils/stream-proxy");

const router = express.Router();

const MAX_REDIRECTS = 5;
const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024; // 2 MB
const UPSTREAM_TIMEOUT_MS = Number(process.env.STREAM_TIMEOUT_MS || 20000);
const STREAM_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function asyncHandler(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (error) {
      next(error);
    }
  };
}

function normalizeReferer(value, targetUrl) {
  if (typeof value === "string" && value.trim()) {
    try {
      return new URL(value.trim()).href;
    } catch (_error) {
      throw new ApiError(400, "Referer invalido");
    }
  }
  return `${new URL(targetUrl).origin}/`;
}

/** Abre la URL remota validando cada salto de redirección (SSRF). */
async function openUpstream(targetUrl, referer, rangeHeader) {
  let currentUrl = targetUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const parsed = await assertSafePublicUrlAsync(currentUrl);

    const headers = {
      "User-Agent": STREAM_USER_AGENT,
      Accept: "*/*",
      Referer: referer,
    };
    if (rangeHeader) {
      headers.Range = rangeHeader;
    }

    let response;
    try {
      response = await axios.get(parsed.href, {
        responseType: "stream",
        maxRedirects: 0,
        headers,
        timeout: UPSTREAM_TIMEOUT_MS,
        validateStatus: (status) => status >= 200 && status < 400,
      });
    } catch (error) {
      const upstreamStatus = error.response?.status;
      if (error.response?.data && typeof error.response.data.destroy === "function") {
        error.response.data.destroy();
      }
      const detail = upstreamStatus
        ? `El servidor de video respondió ${upstreamStatus}`
        : "El servidor de video no respondió";
      throw new ApiError(502, detail, error.message);
    }

    if (response.status >= 300) {
      const location = response.headers.location;
      response.data.destroy();
      if (!location) {
        throw new ApiError(502, "Redireccion sin destino en el servidor de video");
      }
      try {
        currentUrl = new URL(location, parsed).href;
      } catch (_error) {
        throw new ApiError(502, "Redireccion invalida en el servidor de video");
      }
      continue;
    }

    return response;
  }

  throw new ApiError(502, "Demasiadas redirecciones en el servidor de video");
}

function readLimitedText(stream, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    stream.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        stream.destroy();
        reject(new ApiError(413, "La playlist supera el tamaño máximo permitido"));
        return;
      }
      chunks.push(chunk);
    });
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", (error) => reject(new ApiError(502, "Error leyendo la playlist", error.message)));
  });
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { url, referer: rawReferer, sig } = req.query;

    if (typeof url !== "string" || !url || typeof sig !== "string") {
      throw new ApiError(400, "Se requieren los parametros url y sig");
    }

    const referer = typeof rawReferer === "string" ? rawReferer : "";
    if (!isValidSignature(url, referer, sig)) {
      throw new ApiError(403, "Firma invalida o enlace expirado");
    }

    const effectiveReferer = normalizeReferer(referer, url);
    const upstream = await openUpstream(url, effectiveReferer, req.headers.range);

    const contentType = String(upstream.headers["content-type"] || "").toLowerCase();
    const pathname = new URL(url).pathname.toLowerCase();
    const isPlaylist = /\.m3u8$/.test(pathname) || contentType.includes("mpegurl");

    res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");

    if (isPlaylist) {
      const body = await readLimitedText(upstream.data, MAX_PLAYLIST_BYTES);
      const baseUrl = `${req.protocol}://${req.get("host")}`;
      res.setHeader("Cache-Control", "no-store");
      res.status(200).type("application/vnd.apple.mpegurl").send(rewritePlaylist(body, url, effectiveReferer, baseUrl));
      return;
    }

    res.status(upstream.status);
    res.setHeader("Content-Type", contentType || "video/mp4");
    res.setHeader("Accept-Ranges", upstream.headers["accept-ranges"] || "bytes");
    res.setHeader("Cache-Control", "public, max-age=300");
    for (const header of ["content-length", "content-range"]) {
      if (upstream.headers[header]) {
        res.setHeader(header, upstream.headers[header]);
      }
    }

    pipeline(upstream.data, res, (error) => {
      if (error && !res.headersSent) {
        console.warn(`[STREAM] Error reenviando video: ${error.message}`);
      }
    });
  })
);

module.exports = router;
