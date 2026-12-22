/* Static map data (GB egress fix, 2026-12-22).
   The big read-only screening datasets (site lists, parcel outlines, lookup tables, flag reasons) are served as
   static gzip files from GitHub Pages under /data/ instead of Supabase public.map_data. Supabase stays the source
   for sign-in, membership, and the Site Review calls, scores and notes.
   Every loader falls back to the old Supabase map_data read if the static file is missing or fails, so the maps
   keep working even if a publish is incomplete. Files are byte-identical copies of the map_data payloads. */
(function () {
  'use strict';
  if (window.StaticMapData) return;
  var me = document.currentScript;
  var BASE = me && me.src ? new URL('../data/', me.src).href : '../data/';
  var OFF = /[?&]static=0\b/.test(location.search);
  var manifestP = null, cache = {};
  function manifest() {
    if (!manifestP) {
      manifestP = fetch(BASE + 'manifest.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    }
    return manifestP;
  }
  async function gunzipText(buf) {
    var u = new Uint8Array(buf);
    if (u.length > 2 && u[0] === 0x1f && u[1] === 0x8b) {
      return await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    }
    return new TextDecoder().decode(u); // in case a host transparently decoded the .gz file
  }
  function bytes(ds) {
    if (cache[ds]) return cache[ds];
    cache[ds] = (async function () {
      if (OFF) throw new Error('static disabled');
      var man = await manifest();
      var ent = man && man.datasets && man.datasets[ds];
      if (man && !ent) throw new Error('not in manifest');
      var v = ent && ent.sha ? '?v=' + ent.sha : '';
      var r = await fetch(BASE + ds + '.json.gz' + v);
      if (!r.ok) throw new Error('static ' + ds + ' HTTP ' + r.status);
      return await r.arrayBuffer();
    })();
    cache[ds].catch(function () { delete cache[ds]; });
    return cache[ds];
  }
  function toB64(buf) {
    var u = new Uint8Array(buf), s = '', CH = 0x8000;
    for (var i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, u.subarray(i, i + CH));
    return btoa(s);
  }
  window.StaticMapData = {
    base: BASE,
    /* parsed JSON of a dataset (county maps, lookups, reasons) */
    json: async function (ds) { return JSON.parse(await gunzipText(await bytes(ds))); },
    /* base64 of the gzip bytes, the format the SD map's __startMap expects */
    b64: async function (ds) { return toB64(await bytes(ds)); },
    manifest: manifest,
    /* compact site_review_board index: rows of {site_id, apns, rank, market, bucket} (screening columns only) */
    boardIndex: async function () {
      var j = await window.StaticMapData.json('board_index');
      return j.rows.map(function (r) { var o = {}; j.cols.forEach(function (c, i) { o[c] = r[i]; }); return o; });
    }
  };
})();
