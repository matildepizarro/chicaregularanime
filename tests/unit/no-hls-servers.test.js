const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

process.env.NODE_ENV = "test";
const { buildExcludedTokens, filterLinksByServers } = require("../../src/services/animeav1.service");

describe("servidor HLS retirado de la lista de servidores", () => {
  it("HLS siempre está excluido, con o sin Mega", () => {
    assert.equal(buildExcludedTokens(false, "").has("hls"), true);
    assert.equal(buildExcludedTokens(true, "").has("hls"), true);
  });

  it("filtra el enlace HLS y conserva los demás servidores", () => {
    const links = [
      { server: "HLS", token: "hls", url: "https://zilla-networks.com/x.m3u8" },
      { server: "UPNShare", token: "upnshare", url: "https://uns.bio/e/x" },
      { server: "VOE", token: "voe", url: "https://voe.sx/e/y" },
    ];
    const kept = filterLinksByServers(links, buildExcludedTokens(false, "")).map((link) => link.server);
    assert.deepEqual(kept, ["UPNShare", "VOE"]);
  });
});
