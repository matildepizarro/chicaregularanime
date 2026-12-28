const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");

process.env.NODE_ENV = "test";
process.env.API_KEYS = "test-api-key";
process.env.DISABLE_AUTH = "false";
process.env.DISABLE_RATE_LIMIT = "false";
process.env.DAILY_REQUEST_LIMIT = "100";

const { evaluateData, tryEvaluateData } = require("../../src/utils/safe-eval");
const animeService = require("../../src/services/anime.service");
const { app } = require("../../src/server");
const { apiCache } = require("../../src/utils/cache");
const { resetRateLimitStore } = require("../../src/middlewares/rate-limit");

describe("safe-eval: evaluador de datos (reemplaza vm/eval)", () => {
  it("evalúa literales, arreglos y objetos anidados", () => {
    assert.deepEqual(evaluateData("({a: 1, 'b': [true, false, null], c: {d: \"e\"}})"), {
      a: 1,
      b: [true, false, null],
      c: { d: "e" },
    });
  });

  it("evalúa concatenación y slice/substring de cadenas (caso Streamtape)", () => {
    assert.equal(
      tryEvaluateData("('//streamtape.com/get_video?id=' + ('abcdef').slice(2))"),
      "//streamtape.com/get_video?id=cdef"
    );
    assert.equal(tryEvaluateData("('xyz').substring(1) + 'q'"), "yzq");
  });

  it("interpreta void 0 como undefined y no contamina el prototipo con __proto__", () => {
    assert.equal(tryEvaluateData("void 0"), undefined);
    const parsed = evaluateData('({"__proto__": {"polluted": true}})');
    assert.equal(Object.getPrototypeOf(parsed), Object.prototype);
    assert.equal({}.polluted, undefined);
  });

  it("rechaza cualquier payload que intente ejecutar código", () => {
    const payloads = [
      'process.mainModule.require("child_process").execSync("id")',
      'this.constructor.constructor("return process")()',
      'require("fs")',
      "({a: (function(){ return 1; })()})",
      '("x".constructor)',
      '("abc".toString())',
      "(new Date())",
      "(1; process.exit(1))",
      "(`${process.exit(1)}`)",
      '("a" + {})',
      "(a)",
    ];
    for (const payload of payloads) {
      assert.equal(tryEvaluateData(payload), null, `debería bloquear: ${payload}`);
    }
  });

  it("limita la profundidad de anidamiento", () => {
    const deep = "[".repeat(200) + "]".repeat(200);
    assert.equal(tryEvaluateData(deep), null);
  });
});

describe("anime.service: solo proveedores conocidos (sin SSRF)", () => {
  it("rechaza URLs de hosts no soportados sin hacer ninguna petición", async () => {
    await assert.rejects(
      () => animeService.getAnimeInfo("http://169.254.169.254/latest/meta-data/"),
      (error) => error.statusCode === 400
    );
    await assert.rejects(
      () => animeService.getEpisodeLinks("http://127.0.0.1:3000/health", false, ""),
      (error) => error.statusCode === 400
    );
    await assert.rejects(
      () => animeService.getAnimeInfo("https://animeav1.com@169.254.169.254/"),
      (error) => error.statusCode === 400
    );
  });
});

describe("API: endurecimiento HTTP", () => {
  let server;
  let baseUrl;
  const authHeaders = { "X-API-Key": "test-api-key" };

  before(async () => {
    apiCache.clear();
    resetRateLimitStore();
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("image-proxy bloquea IPs privadas en la URL inicial", async () => {
    const res = await fetch(
      `${baseUrl}/api/v1/anime/image-proxy?url=${encodeURIComponent("http://127.0.0.1/admin.png")}`
    );
    assert.equal(res.status, 400);
  });

  it("image-proxy exige el parámetro url", async () => {
    const res = await fetch(`${baseUrl}/api/v1/anime/image-proxy`);
    assert.equal(res.status, 400);
  });

  it("/resolve rechaza más de 10 URLs por solicitud", async () => {
    const urls = Array.from({ length: 11 }, (_, i) => `https://animeav1.com/x${i}`);
    const res = await fetch(
      `${baseUrl}/api/v1/anime/resolve?urls=${encodeURIComponent(JSON.stringify(urls))}`,
      { headers: authHeaders }
    );
    assert.equal(res.status, 400);
  });

  it("/resolve bloquea URLs internas antes de tocar la red o el navegador", async () => {
    const res = await fetch(
      `${baseUrl}/api/v1/anime/resolve?url=${encodeURIComponent("http://169.254.169.254/latest")}`,
      { headers: authHeaders }
    );
    assert.equal(res.status, 404);
  });

  it("/info rechaza hosts fuera de la lista de proveedores", async () => {
    const res = await fetch(
      `${baseUrl}/api/v1/anime/info?url=${encodeURIComponent("http://10.0.0.1/secret")}`,
      { headers: authHeaders }
    );
    assert.equal(res.status, 400);
  });
});
