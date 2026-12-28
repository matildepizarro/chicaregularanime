const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

process.env.NODE_ENV = "test";
const { resolveWithStaticHtml } = require("../../src/utils/resolvers");

const EMBED_REFERER = "https://uns.bio/";
const JW_HTML = `<html><script>
  jwplayer("player").setup({ sources: [{ file: "/hls/master.m3u8", type: "hls" }] });
</script></html>`;
const ESCAPED_HTML = `<script>var cfg={"file":"https:\\/\\/cdn.example.test\\/v\\/video.mp4"}</script>`;
const NO_VIDEO_HTML = `<html><body><p>Sin video aquí</p></body></html>`;

describe("resolveWithStaticHtml: fuente de video sin navegador", () => {
  let server;
  let base;

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.headers.referer !== EMBED_REFERER) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      const bodies = { "/jw": JW_HTML, "/escaped": ESCAPED_HTML, "/none": NO_VIDEO_HTML };
      if (bodies[req.url]) {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(bodies[req.url]);
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  it("encuentra file:\"...m3u8\" relativo de JW Player y lo vuelve absoluto", async () => {
    const found = await resolveWithStaticHtml(`${base}/jw`, EMBED_REFERER);
    assert.equal(found, `${base}/hls/master.m3u8`);
  });

  it("desescapa URLs con \\/ dentro de JSON incrustado", async () => {
    const found = await resolveWithStaticHtml(`${base}/escaped`, EMBED_REFERER);
    assert.equal(found, "https://cdn.example.test/v/video.mp4");
  });

  it("devuelve null si la página no tiene video", async () => {
    assert.equal(await resolveWithStaticHtml(`${base}/none`, EMBED_REFERER), null);
  });

  it("devuelve null si el embed rechaza el Referer (no bloquea el flujo)", async () => {
    assert.equal(await resolveWithStaticHtml(`${base}/jw`, "https://otro.example/"), null);
  });
});
