/* Transparent gzip layer for the GTA 3 web port.
 *
 * Every game asset in this folder is stored gzipped on disk (audio/, models/,
 * txd/, re3.data.00N, lazy_manifest.json) - that is what keeps the repo inside
 * GitHub Pages' 1GB budget. re3.js reaches all of them through plain fetch(), so
 * wrapping the global here means the engine asks for <name>.gz and gets inflated
 * bytes back, without re3.js knowing anything changed. Files that are NOT stored
 * gzipped (re3.wasm, re3.js, index.html, this file) never match, so they are
 * passed straight through.
 *
 * Loaded before re3.js.
 */
(function () {
  "use strict";

  var rawFetch = window.fetch;
  if (typeof rawFetch !== "function") return;
  rawFetch = rawFetch.bind(window);

  if (typeof DecompressionStream !== "function") {
    console.error("[gz] This browser has no DecompressionStream - the compressed GTA 3 assets cannot be read.");
    return;
  }

  // Relative to this document: which paths exist only as <path>.gz
  var COMPRESSED = /^(?:re3\.data\.\d{3}|lazy_manifest\.json)$|^(?:audio|models|txd)\//i;

  function gzUrlFor(input) {
    var url;
    if (typeof input === "string") url = input;
    else if (input && typeof input.url === "string") url = input.url;
    else return null;
    var abs;
    try { abs = new URL(url, location.href).href; } catch (e) { return null; }
    var base = location.href.replace(/[^/]*$/, "");
    if (abs.indexOf(base) !== 0) return null;
    return COMPRESSED.test(abs.slice(base.length)) ? abs + ".gz" : null;
  }

  /* A .gz response can arrive either as raw gzip bytes or already inflated, if
   * the host decided to re-encode it. Headers cannot tell the two apart - the
   * browser strips Content-Encoding once it has decoded - so peek at the first
   * two bytes instead. Gzip always starts 1f 8b; no GTA 3 asset does. */
  function inflate(resp) {
    var headers = new Headers();
    var ct = resp.headers.get("content-type");
    if (ct) headers.set("content-type", ct);

    function wrap(stream) {
      return new Response(stream, { status: resp.status, headers: headers });
    }

    var body = resp.body;
    if (!body || !body.getReader) {
      return resp.arrayBuffer().then(function (buf) {
        return wrap(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip")));
      });
    }

    var reader = body.getReader();
    return reader.read().then(function (first) {
      var head = first && !first.done ? first.value : new Uint8Array(0);
      var stillGzipped = head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b;
      var stream = new ReadableStream({
        start: function (c) { if (head.length) c.enqueue(head); },
        pull: function (c) {
          return reader.read().then(function (r) {
            if (r.done) c.close(); else c.enqueue(r.value);
          });
        },
        cancel: function (reason) { return reader.cancel(reason); }
      });
      return wrap(stillGzipped ? stream.pipeThrough(new DecompressionStream("gzip")) : stream);
    });
  }

  window.fetch = function (input, init) {
    var gzUrl = gzUrlFor(input);
    if (!gzUrl) return rawFetch(input, init);
    return rawFetch(gzUrl, init).then(function (resp) {
      // Not there gzipped after all - fall back to the plain file so a missing
      // asset reports exactly the way it did before this layer existed.
      if (!resp.ok) return rawFetch(input, init);
      return inflate(resp);
    });
  };
})();
