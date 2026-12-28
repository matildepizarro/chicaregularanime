const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

process.env.NODE_ENV = "test";
process.env.API_KEYS = "test-api-key";
process.env.DISABLE_AUTH = "false";
process.env.DISABLE_RATE_LIMIT = "false";
process.env.STREAM_PROXY_SECRET = "test-stream-secret";

// El servidor de video falso vive en 127.0.0.1: se permite solo en este proceso de pruebas.
// Debe parchearse ANTES de cargar las rutas, que desestructuran la función al cargarse.
const security = require("../../src/utils/security");
security.assertSafePublicUrlAsync = async (value) => new URL(value);

const { app } = require("../../src/server");
const { buildProxyUrl, isValidSignature, rewritePlaylist } = require("../../src/utils/stream-proxy");

const EMBED_REFERER = "https://embed.example/page";
const MP4_BYTES = Buffer.alloc(4096, 7);
const SEGMENT_BYTES = Buffer.from("0123456789abcdef");

function createUpstream() {
  return http.createServer((req, res) => {
    // Simula un proveedor que rechaza peticiones sin el Referer correcto
    if (req.headers.referer !== EMBED_REFERER) {
      res.writeHead(403, { "Content-Type": "text/html" });
      res.end("forbidden");
      return;
    }

    if (req.url === "/video.mp4") {
      const range = req.headers.range;
      if (range) {
        const [startRaw, endRaw] = range.replace("bytes=", "").split("-");
        const start = Number(startRaw);
        const end = endRaw ? Number(endRaw) : MP4_BYTES.length - 1;
        const chunk = MP4_BYTES.subarray(start, end + 1);
        res.writeHead(206, {
          "Content-Type": "video/mp4",
          "Content-Length": chunk.length,
          "Content-Range": `bytes ${start}-${end}/${MP4_BYTES.length}`,
        });
        res.end(chunk);
        return;
      }
      res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": MP4_BYTES.length });
      res.end(MP4_BYTES);
      return;
    }

    if (req.url === "/hls/index.m3u8") {
      res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl" });
      res.end("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\n#EXTINF:4.0,\nseg0.ts\n#EXT-X-ENDLIST\n");
      return;
    }

    if (req.url === "/hls/seg0.ts") {
      res.writeHead(200, { "Content-Type": "video/mp2t", "Content-Length": SEGMENT_BYTES.length });
      res.end(SEGMENT_BYTES);
      return;
    }

    res.writeHead(404);
    res.end();
  });
}

describe("stream-proxy: firma y reescritura", () => {
  it("firma válida se acepta y cualquier cambio en URL o referer se rechaza", () => {
    const base = "http://localhost:3000";
    const target = "https://cdn.example/video.mp4";
    const proxied = new URL(buildProxyUrl(base, target, EMBED_REFERER));
    const sig = proxied.searchParams.get("sig");

    assert.equal(isValidSignature(target, EMBED_REFERER, sig), true);
    assert.equal(isValidSignature("https://evil.example/video.mp4", EMBED_REFERER, sig), false);
    assert.equal(isValidSignature(target, "https://otro.example/", sig), false);
    assert.equal(isValidSignature(target, EMBED_REFERER, "nope"), false);
  });

  it("reescribe segmentos y claves HLS a través del proxy, y no toca los data: URI", () => {
    const playlist = [
      "#EXTM3U",
      '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
      '#EXT-X-KEY:METHOD=NONE,URI="data:text/plain;base64,AAAA"',
      "#EXTINF:4.0,",
      "seg0.ts",
    ].join("\n");

    const rewritten = rewritePlaylist(playlist, "https://cdn.example/hls/index.m3u8", EMBED_REFERER, "http://localhost:3000");

    assert.match(rewritten, /URI="http:\/\/localhost:3000\/api\/v1\/anime\/stream\?url=https%3A%2F%2Fcdn\.example%2Fhls%2Fkey\.bin/);
    assert.match(rewritten, /\nhttp:\/\/localhost:3000\/api\/v1\/anime\/stream\?url=https%3A%2F%2Fcdn\.example%2Fhls%2Fseg0\.ts/);
    assert.match(rewritten, /URI="data:text\/plain;base64,AAAA"/);
  });
});

describe("stream-proxy: endpoint /api/v1/anime/stream", () => {
  let upstream;
  let upstreamBase;
  let server;
  let baseUrl;

  before(async () => {
    upstream = createUpstream();
    await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    upstreamBase = `http://127.0.0.1:${upstream.address().port}`;

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => upstream.close(resolve));
  });

  it("rechaza peticiones sin firma", async () => {
    const res = await fetch(`${baseUrl}/api/v1/anime/stream?url=${encodeURIComponent(`${upstreamBase}/video.mp4`)}`);
    assert.equal(res.status, 400);
  });

  it("rechaza firmas alteradas (proxy abierto no permitido)", async () => {
    const signed = new URL(buildProxyUrl(baseUrl, `${upstreamBase}/video.mp4`, EMBED_REFERER));
    signed.searchParams.set("url", `${upstreamBase}/hls/seg0.ts`);
    const res = await fetch(signed);
    assert.equal(res.status, 403);
  });

  it("reenvía el video completo con Referer y CORS", async () => {
    const proxied = buildProxyUrl(baseUrl, `${upstreamBase}/video.mp4`, EMBED_REFERER);
    const res = await fetch(proxied);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    const body = Buffer.from(await res.arrayBuffer());
    assert.equal(body.length, MP4_BYTES.length);
  });

  it("responde 206 con el rango pedido (necesario para adelantar el video)", async () => {
    const proxied = buildProxyUrl(baseUrl, `${upstreamBase}/video.mp4`, EMBED_REFERER);
    const res = await fetch(proxied, { headers: { Range: "bytes=0-99" } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), `bytes 0-99/${MP4_BYTES.length}`);
    assert.equal((await res.arrayBuffer()).byteLength, 100);
  });

  it("si el proveedor rechaza el Referer, responde 502 con el motivo", async () => {
    const wrong = buildProxyUrl(baseUrl, `${upstreamBase}/video.mp4`, "https://otro.example/");
    const res = await fetch(wrong);
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.match(body.message, /403/);
  });

  it("reescribe la playlist y sus segmentos son alcanzables a través del proxy", async () => {
    const playlistUrl = buildProxyUrl(baseUrl, `${upstreamBase}/hls/index.m3u8`, EMBED_REFERER);
    const res = await fetch(playlistUrl);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /mpegurl/);

    const text = await res.text();
    const segmentLine = text.split("\n").find((line) => line.includes("seg0.ts"));
    assert.ok(segmentLine, "la playlist debe contener el segmento proxeado");

    const segment = await fetch(segmentLine);
    assert.equal(segment.status, 200);
    assert.equal(Buffer.from(await segment.arrayBuffer()).toString(), SEGMENT_BYTES.toString());
  });
});
