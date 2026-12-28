"use strict";

const crypto = require("node:crypto");
const { URL } = require("node:url");

/**
 * Proxy de streams: el navegador no puede enviar el header Referer que exigen
 * muchos proveedores de video (ni evitar CORS). El backend hace esa petición y
 * reenvía los bytes con CORS. Para que no sea un proxy abierto, cada URL
 * proxeada lleva una firma HMAC que solo emite /resolve.
 */

let secret = (process.env.STREAM_PROXY_SECRET || "").trim();
if (!secret) {
  secret = crypto.randomBytes(32).toString("hex");
  console.warn(
    "[STREAM] STREAM_PROXY_SECRET no configurado: se usa una clave temporal. Los enlaces de stream expiran al reiniciar el servidor."
  );
}

function sign(targetUrl, referer) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${targetUrl}\n${referer || ""}`)
    .digest("hex");
}

function isValidSignature(targetUrl, referer, signature) {
  if (typeof signature !== "string" || !/^[0-9a-f]{64}$/.test(signature)) {
    return false;
  }
  const expected = Buffer.from(sign(targetUrl, referer), "hex");
  const received = Buffer.from(signature, "hex");
  return crypto.timingSafeEqual(expected, received);
}

function buildProxyUrl(baseUrl, targetUrl, referer) {
  const params = new URLSearchParams({ url: targetUrl, sig: sign(targetUrl, referer) });
  if (referer) {
    params.set("referer", referer);
  }
  return `${baseUrl}/api/v1/anime/stream?${params.toString()}`;
}

/**
 * Reescribe una playlist HLS para que TODAS las URLs (segmentos, variantes,
 * claves de cifrado y mapas) pasen por el proxy firmado.
 */
function rewritePlaylist(text, playlistUrl, referer, baseUrl) {
  const toProxy = (value) => {
    if (/^data:/i.test(value)) {
      return value;
    }
    try {
      return buildProxyUrl(baseUrl, new URL(value, playlistUrl).href, referer);
    } catch (_error) {
      return value;
    }
  };

  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) {
        return line;
      }
      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri) => `URI="${toProxy(uri)}"`);
      }
      return toProxy(trimmed);
    })
    .join("\n");
}

module.exports = { buildProxyUrl, isValidSignature, rewritePlaylist, sign };
